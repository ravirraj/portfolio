import { ConversationHistory } from "../../../../../assistant/conversation/history.ts";
import { ConversationalOrchestrator } from "../../../../../assistant/conversation/orchestrator.ts";
import {
  MAX_REQUEST_BODY_BYTES,
  RequestValidationError,
  validateChatRequest,
} from "../../../../../assistant/generation/validation.ts";
import {
  createAssistantRateLimiter,
  extractHashedClientKey,
  isAssistantEnabled,
  resolveClientIdSecret,
} from "../../../../../assistant/security/rate-limit.ts";
import { authenticateAssistantRequest } from "../../../../../assistant/security/ssh-auth.ts";
import { sharedTelemetry } from "../../../../../assistant/security/telemetry.ts";

const MAX_STREAM_DURATION_MS = 45_000;
const DISALLOWED_CONTENT_TYPES = [
  "multipart/form-data",
  "application/x-www-form-urlencoded",
  "text/html",
  "application/xml",
  "text/xml",
];

let cachedOrchestrator: ConversationalOrchestrator | null = null;
const rateLimiter = createAssistantRateLimiter();

function getOrchestrator(): ConversationalOrchestrator {
  if (!cachedOrchestrator) {
    cachedOrchestrator = new ConversationalOrchestrator();
  }
  return cachedOrchestrator;
}

class PayloadTooLargeError extends Error {}

const MAX_BODY_READ_MS = 10_000;

async function readBoundedBody(
  request: Request,
  maxBytes: number,
): Promise<string> {
  if (!request.body) {
    return await request.text();
  }
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  const onAbort = () => {
    void reader.cancel().catch(() => {});
  };
  request.signal.addEventListener("abort", onAbort, { once: true });
  const timer = setTimeout(onAbort, MAX_BODY_READ_MS);

  try {
    while (true) {
      if (request.signal.aborted) {
        throw new Error("Request aborted");
      }
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel().catch(() => {});
          throw new PayloadTooLargeError();
        }
        chunks.push(value);
      }
    }
  } finally {
    clearTimeout(timer);
    request.signal.removeEventListener("abort", onAbort);
    reader.releaseLock();
  }

  const combined = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder("utf-8", { fatal: false }).decode(combined);
}

function isDisallowedContentType(contentType: string | null): boolean {
  if (!contentType) return false;
  const lower = contentType.toLowerCase();
  return DISALLOWED_CONTENT_TYPES.some((disallowed) =>
    lower.includes(disallowed),
  );
}

export async function POST(request: Request): Promise<Response> {
  sharedTelemetry.recordRequest();

  if (!isAssistantEnabled()) {
    return Response.json(
      {
        error: "The AI assistant is temporarily disabled.",
        code: "ASSISTANT_DISABLED",
      },
      {
        status: 503,
        headers: { "Retry-After": "300" },
      },
    );
  }

  if (isDisallowedContentType(request.headers.get("content-type"))) {
    return Response.json(
      { error: "Unsupported Content-Type. Expected application/json." },
      { status: 415 },
    );
  }

  const contentLength = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(contentLength) && contentLength > MAX_REQUEST_BODY_BYTES) {
    return Response.json(
      { error: `Request body exceeds ${MAX_REQUEST_BODY_BYTES} bytes.` },
      { status: 413 },
    );
  }

  const auth = authenticateAssistantRequest(request, resolveClientIdSecret());
  if (auth.mode === "error") {
    return Response.json(
      { error: auth.message, code: auth.code },
      {
        status: auth.status,
        headers:
          auth.status === 401 ? { "WWW-Authenticate": "Bearer" } : undefined,
      },
    );
  }

  const decision =
    auth.mode === "ssh"
      ? await rateLimiter.acquireSshAsync(auth.sshSessionKey)
      : await rateLimiter.acquireAsync(extractHashedClientKey(request));
  if (!decision.allowed) {
    sharedTelemetry.recordRateLimited();
    return Response.json(
      {
        error: "Too many requests. Please slow down and try again shortly.",
        code: "RATE_LIMITED",
      },
      {
        status: 429,
        headers: {
          "Retry-After": String(decision.retryAfterSeconds),
        },
      },
    );
  }

  let released = false;
  const releaseOnce = async () => {
    if (released) return;
    released = true;
    await decision.release();
  };

  let rawText: string;
  try {
    rawText = await readBoundedBody(request, MAX_REQUEST_BODY_BYTES);
  } catch (err) {
    await releaseOnce();
    if (err instanceof PayloadTooLargeError) {
      return Response.json(
        { error: `Request body exceeds ${MAX_REQUEST_BODY_BYTES} bytes.` },
        { status: 413 },
      );
    }
    return Response.json(
      { error: "Unable to read request body." },
      { status: 400 },
    );
  }

  if (Buffer.byteLength(rawText, "utf8") > MAX_REQUEST_BODY_BYTES) {
    await releaseOnce();
    return Response.json(
      { error: `Request body exceeds ${MAX_REQUEST_BODY_BYTES} bytes.` },
      { status: 413 },
    );
  }

  let rawBody: unknown;
  try {
    rawBody = JSON.parse(rawText);
  } catch {
    await releaseOnce();
    return Response.json(
      { error: "Malformed JSON request body." },
      { status: 400 },
    );
  }

  let validated;
  try {
    validated = validateChatRequest(rawBody);
  } catch (err) {
    await releaseOnce();
    if (err instanceof RequestValidationError) {
      return Response.json({ error: err.message }, { status: err.statusCode });
    }
    return Response.json({ error: "Invalid request." }, { status: 400 });
  }

  if (request.signal.aborted) {
    await releaseOnce();
    return Response.json({ error: "Request cancelled." }, { status: 499 });
  }

  const history = new ConversationHistory(
    validated.history.map((turn, idx) => ({
      id: `turn-${idx}`,
      role: turn.role,
      content: turn.content,
      createdAt: new Date().toISOString(),
    })),
  );

  const orchestrator = getOrchestrator();

  if (!validated.stream) {
    const reqAbort = new AbortController();
    const onAbort = () => reqAbort.abort();
    request.signal.addEventListener("abort", onAbort, { once: true });
    const timer = setTimeout(() => reqAbort.abort(), MAX_STREAM_DURATION_MS);

    try {
      const result = await orchestrator.answer({
        query: validated.message,
        history: history.getMessages(),
        signal: reqAbort.signal,
        consumeProviderBudget: (kind) =>
          rateLimiter.consumeProviderCallAsync(kind),
      });

      return Response.json({
        answer: result.answer,
        sources: result.sources,
        status: result.status,
        suggestedFollowUps: result.suggestedFollowUps,
        relatedProjects: result.relatedProjects,
        retrievalStrategy: result.retrievalStrategy,
        providerMetadata: {
          provider: result.providerMetadata.provider,
          model: result.providerMetadata.model,
          failoverUsed: result.providerMetadata.failoverUsed,
          fallbackUsed: result.providerMetadata.fallbackUsed,
          latencyMs: result.providerMetadata.latencyMs,
        },
      });
    } catch {
      return Response.json(
        { error: "Unable to process request right now." },
        { status: 503 },
      );
    } finally {
      clearTimeout(timer);
      request.signal.removeEventListener("abort", onAbort);
      await releaseOnce();
    }
  }

  const encoder = new TextEncoder();
  const streamAbort = new AbortController();
  const onRequestAbort = () => streamAbort.abort();
  request.signal.addEventListener("abort", onRequestAbort, { once: true });
  const streamTimer = setTimeout(
    () => streamAbort.abort(),
    MAX_STREAM_DURATION_MS,
  );

  const cleanupStream = async () => {
    clearTimeout(streamTimer);
    request.signal.removeEventListener("abort", onRequestAbort);
    await releaseOnce();
  };

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const sendEvent = (payload: unknown) => {
        if (streamAbort.signal.aborted) return;
        try {
          controller.enqueue(
            encoder.encode(`data: ${JSON.stringify(payload)}\n\n`),
          );
        } catch {
          streamAbort.abort();
        }
      };

      try {
        for await (const ev of orchestrator.streamAnswer({
          query: validated.message,
          history: history.getMessages(),
          signal: streamAbort.signal,
          consumeProviderBudget: (kind) =>
            rateLimiter.consumeProviderCallAsync(kind),
        })) {
          if (streamAbort.signal.aborted) break;
          sendEvent(ev);
        }
      } catch {
        if (!streamAbort.signal.aborted) {
          sendEvent({
            type: "error",
            code: "STREAM_ERROR",
            message: "Unable to complete the response stream.",
          });
        }
      } finally {
        await cleanupStream();
        try {
          controller.close();
        } catch {
          // Stream may already be closed/cancelled by consumer.
        }
      }
    },
    async cancel() {
      streamAbort.abort();
      await cleanupStream();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
