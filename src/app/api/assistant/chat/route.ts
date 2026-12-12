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
} from "../../../../../assistant/security/rate-limit.ts";
import { sharedTelemetry } from "../../../../../assistant/security/telemetry.ts";

let cachedOrchestrator: ConversationalOrchestrator | null = null;
const rateLimiter = createAssistantRateLimiter();

function getOrchestrator(): ConversationalOrchestrator {
  if (!cachedOrchestrator) {
    cachedOrchestrator = new ConversationalOrchestrator();
  }
  return cachedOrchestrator;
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

  const clientKey = extractHashedClientKey(request);
  const decision = await rateLimiter.acquireAsync(clientKey);
  if (!decision.allowed) {
    sharedTelemetry.recordRateLimited();
    return Response.json(
      {
        error: "Too many requests. Please slow down and try again shortly.",
      },
      {
        status: 429,
        headers: {
          "Retry-After": String(decision.retryAfterSeconds),
        },
      },
    );
  }

  let rawText: string;
  try {
    rawText = await request.text();
  } catch {
    decision.release();
    return Response.json(
      { error: "Unable to read request body." },
      { status: 400 },
    );
  }

  if (Buffer.byteLength(rawText, "utf8") > MAX_REQUEST_BODY_BYTES) {
    decision.release();
    return Response.json(
      { error: `Request body exceeds ${MAX_REQUEST_BODY_BYTES} bytes.` },
      { status: 413 },
    );
  }

  let rawBody: unknown;
  try {
    rawBody = JSON.parse(rawText);
  } catch {
    decision.release();
    return Response.json(
      { error: "Malformed JSON request body." },
      { status: 400 },
    );
  }

  let validated;
  try {
    validated = validateChatRequest(rawBody);
  } catch (err) {
    decision.release();
    if (err instanceof RequestValidationError) {
      return Response.json({ error: err.message }, { status: err.statusCode });
    }
    return Response.json({ error: "Invalid request." }, { status: 400 });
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
    try {
      const result = await orchestrator.answer({
        query: validated.message,
        history: history.getMessages(),
        signal: request.signal,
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
      await decision.release();
    }
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const sendEvent = (payload: unknown) => {
        controller.enqueue(
          encoder.encode(`data: ${JSON.stringify(payload)}\n\n`),
        );
      };

      try {
        for await (const ev of orchestrator.streamAnswer({
          query: validated.message,
          history: history.getMessages(),
          signal: request.signal,
          consumeProviderBudget: (kind) =>
            rateLimiter.consumeProviderCallAsync(kind),
        })) {
          if (request.signal.aborted) break;
          sendEvent(ev);
        }
      } catch {
        if (!request.signal.aborted) {
          sendEvent({
            type: "error",
            code: "STREAM_ERROR",
            message: "Unable to complete the response stream.",
          });
        }
      } finally {
        await decision.release();
        controller.close();
      }
    },
    async cancel() {
      await decision.release();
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
