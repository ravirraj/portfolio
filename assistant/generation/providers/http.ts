import {
  GenerationError,
  type GenerationErrorCode,
  type GenerationProviderId,
} from "../types.ts";

export function parseRetryAfterMs(headers: Headers): number | undefined {
  const raw = headers.get("retry-after");
  if (!raw) return undefined;
  const seconds = Number(raw);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.round(seconds * 1000);
  }
  const dateMs = Date.parse(raw);
  if (Number.isFinite(dateMs)) {
    return Math.max(0, dateMs - Date.now());
  }
  return undefined;
}

export function classifyHttpError(
  provider: GenerationProviderId,
  status: number,
  bodyText: string,
  headers: Headers,
): GenerationError {
  const retryAfterMs = parseRetryAfterMs(headers);
  const lower = bodyText.toLowerCase();

  let code: GenerationErrorCode = "UNKNOWN";
  let retryable = false;

  if (status === 401 || status === 403) {
    code = "AUTH_ERROR";
  } else if (status === 400 || status === 404 || status === 422) {
    code = "INVALID_REQUEST";
  } else if (status === 429) {
    code =
      lower.includes("quota") || lower.includes("exhausted")
        ? "QUOTA_EXHAUSTED"
        : "RATE_LIMIT";
    retryable = true;
  } else if (status >= 500 && status <= 599) {
    code = "UNAVAILABLE";
    retryable = true;
  }

  return new GenerationError({
    message: `${provider} HTTP ${status}: ${bodyText.slice(0, 300)}`,
    code,
    provider,
    retryable,
    statusCode: status,
    retryAfterMs,
  });
}

export function createLinkedAbortSignal(
  timeoutMs: number,
  externalSignal?: AbortSignal,
): { signal: AbortSignal; cleanup: () => void; didTimeout: () => boolean } {
  const controller = new AbortController();
  let timedOut = false;

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort(new Error("Request timed out"));
  }, timeoutMs);

  const onExternalAbort = () => {
    controller.abort(externalSignal?.reason);
  };

  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort(externalSignal.reason);
    } else {
      externalSignal.addEventListener("abort", onExternalAbort, { once: true });
    }
  }

  return {
    signal: controller.signal,
    didTimeout: () => timedOut,
    cleanup: () => {
      clearTimeout(timer);
      if (externalSignal) {
        externalSignal.removeEventListener("abort", onExternalAbort);
      }
    },
  };
}

export async function* parseSseDataLines(
  body: ReadableStream<Uint8Array>,
): AsyncIterable<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      let newlineIdx = buffer.indexOf("\n");
      while (newlineIdx !== -1) {
        const line = buffer.slice(0, newlineIdx).trim();
        buffer = buffer.slice(newlineIdx + 1);
        if (line.startsWith("data:")) {
          const payload = line.slice(5).trim();
          if (payload && payload !== "[DONE]") {
            yield payload;
          }
        }
        newlineIdx = buffer.indexOf("\n");
      }
    }

    const tail = buffer.trim();
    if (tail.startsWith("data:")) {
      const payload = tail.slice(5).trim();
      if (payload && payload !== "[DONE]") {
        yield payload;
      }
    }
  } finally {
    reader.releaseLock();
  }
}
