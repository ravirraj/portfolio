import {
  MAX_ASSISTANT_HISTORY_TURNS,
  type AssistantSseEvent,
  type ChatMessage,
} from "./types.ts";

export class AssistantApiError extends Error {
  readonly status: number;
  readonly retryAfterSeconds?: number;

  constructor(message: string, status: number, retryAfterSeconds?: number) {
    super(message);
    this.name = "AssistantApiError";
    this.status = status;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export function extractSseEvents(buffer: string): {
  events: AssistantSseEvent[];
  remainder: string;
} {
  const events: AssistantSseEvent[] = [];
  const normalized = buffer.replace(/\r\n/g, "\n");
  const blocks = normalized.split("\n\n");
  const remainder = blocks.pop() ?? "";

  for (const block of blocks) {
    const lines = block.split("\n");
    const dataLines: string[] = [];
    for (const line of lines) {
      if (line.startsWith("data:")) {
        dataLines.push(line.slice(5).trim());
      }
    }
    if (dataLines.length === 0) continue;

    const payload = dataLines.join("\n");
    if (!payload || payload === "[DONE]") continue;

    try {
      const parsed = JSON.parse(payload) as AssistantSseEvent;
      if (parsed && typeof parsed.type === "string") {
        events.push(parsed);
      }
    } catch {
      // Ignore malformed SSE JSON chunk rather than crashing the stream consumer.
    }
  }

  return { events, remainder };
}

export function serializeHistoryForApi(
  messages: ChatMessage[],
): Array<{ role: "user" | "assistant"; content: string }> {
  return messages
    .filter((m) => m.content.trim().length > 0 && !m.error)
    .slice(-MAX_ASSISTANT_HISTORY_TURNS)
    .map((m) => ({
      role: m.role,
      content: m.content.trim().slice(0, 1200),
    }));
}

export async function streamAssistantChat(params: {
  message: string;
  history: ChatMessage[];
  signal?: AbortSignal;
  onEvent: (event: AssistantSseEvent) => void;
}): Promise<void> {
  const res = await fetch("/api/assistant/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      message: params.message,
      history: serializeHistoryForApi(params.history),
      stream: true,
    }),
    signal: params.signal,
  });

  if (!res.ok) {
    const retryAfterRaw = res.headers.get("retry-after");
    const retryAfterSeconds = retryAfterRaw ? Number(retryAfterRaw) : undefined;
    let errorMessage = "Unable to reach the assistant right now. Please try again.";
    try {
      const errJson = (await res.json()) as { error?: string };
      if (res.status === 429) {
        errorMessage = retryAfterSeconds
          ? `Too many requests. Please try again in ${retryAfterSeconds}s.`
          : "Too many requests. Please try again in a moment.";
      } else if (errJson?.error && res.status < 500) {
        errorMessage = errJson.error;
      }
    } catch {
      if (res.status === 429) {
        errorMessage = "Too many requests. Please try again in a moment.";
      }
    }
    throw new AssistantApiError(
      errorMessage,
      res.status,
      Number.isFinite(retryAfterSeconds) ? retryAfterSeconds : undefined,
    );
  }

  if (!res.body) {
    throw new AssistantApiError("Empty response stream.", 502);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const { events, remainder } = extractSseEvents(buffer);
      buffer = remainder;
      for (const ev of events) {
        params.onEvent(ev);
      }
    }

    if (buffer.trim()) {
      const { events } = extractSseEvents(`${buffer}\n\n`);
      for (const ev of events) {
        params.onEvent(ev);
      }
    }
  } finally {
    reader.releaseLock();
  }
}
