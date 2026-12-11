import {
  DEFAULT_GENERATION_TIMEOUT_MS,
  DEFAULT_MAX_OUTPUT_TOKENS,
  DEFAULT_TEMPERATURE,
  GEMINI_API_BASE,
  GEMINI_DEFAULT_MODEL,
} from "../config.ts";
import type { GenerationProvider } from "../interface.ts";
import {
  GenerationError,
  type GenerationRequest,
  type GenerationResult,
  type GenerationStreamChunk,
  type TokenUsage,
} from "../types.ts";
import {
  classifyHttpError,
  createLinkedAbortSignal,
  parseSseDataLines,
} from "./http.ts";

export interface GeminiProviderOptions {
  apiKey?: string;
  model?: string;
  apiBase?: string;
  fetchFn?: typeof fetch;
}

interface GeminiResponsePayload {
  candidates?: Array<{
    content?: { parts?: Array<{ text?: string }> };
    finishReason?: string;
  }>;
  usageMetadata?: {
    promptTokenCount?: number;
    candidatesTokenCount?: number;
    totalTokenCount?: number;
  };
}

function mapUsage(
  meta?: GeminiResponsePayload["usageMetadata"],
): TokenUsage | undefined {
  if (!meta) return undefined;
  return {
    inputTokens: meta.promptTokenCount,
    outputTokens: meta.candidatesTokenCount,
    totalTokens: meta.totalTokenCount,
  };
}

function buildGeminiBody(request: GenerationRequest) {
  const systemParts = request.messages
    .filter((m) => m.role === "system")
    .map((m) => ({ text: m.content }));

  const contents = request.messages
    .filter((m) => m.role !== "system")
    .map((m) => ({
      role: m.role === "assistant" ? "model" : "user",
      parts: [{ text: m.content }],
    }));

  return {
    ...(systemParts.length > 0
      ? { systemInstruction: { parts: systemParts } }
      : {}),
    contents,
    generationConfig: {
      temperature: request.temperature ?? DEFAULT_TEMPERATURE,
      maxOutputTokens: request.maxTokens ?? DEFAULT_MAX_OUTPUT_TOKENS,
      ...(request.responseFormat === "json"
        ? { responseMimeType: "application/json" }
        : {}),
    },
  };
}

export class GeminiGenerationProvider implements GenerationProvider {
  readonly id = "gemini" as const;
  readonly defaultModel: string;
  private readonly apiKeyOverride?: string;
  private readonly apiBase: string;
  private readonly fetchFn: typeof fetch;

  constructor(options: GeminiProviderOptions = {}) {
    this.apiKeyOverride = options.apiKey;
    this.defaultModel =
      options.model ??
      process.env.GEMINI_GENERATION_MODEL ??
      GEMINI_DEFAULT_MODEL;
    this.apiBase = options.apiBase ?? GEMINI_API_BASE;
    this.fetchFn = options.fetchFn ?? fetch;
  }

  private getApiKey(): string {
    const key =
      this.apiKeyOverride ??
      process.env.GEMINI_API_KEY ??
      process.env.GOOGLE_API_KEY;
    if (!key || !key.trim()) {
      throw new GenerationError({
        message: "GEMINI_API_KEY is not configured",
        code: "CONFIG_ERROR",
        provider: this.id,
        retryable: false,
      });
    }
    return key.trim();
  }

  isConfigured(): boolean {
    const key =
      this.apiKeyOverride ??
      process.env.GEMINI_API_KEY ??
      process.env.GOOGLE_API_KEY;
    return Boolean(key && key.trim().length > 0);
  }

  async generate(request: GenerationRequest): Promise<GenerationResult> {
    const apiKey = this.getApiKey();
    const model = request.model ?? this.defaultModel;
    const timeoutMs = request.timeoutMs ?? DEFAULT_GENERATION_TIMEOUT_MS;
    const started = performance.now();
    const linked = createLinkedAbortSignal(timeoutMs, request.signal);

    try {
      const url = `${this.apiBase}/${encodeURIComponent(model)}:generateContent`;
      const res = await this.fetchFn(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey,
        },
        body: JSON.stringify(buildGeminiBody(request)),
        signal: linked.signal,
      });

      if (!res.ok) {
        const bodyText = await res.text().catch(() => "");
        throw classifyHttpError(this.id, res.status, bodyText, res.headers);
      }

      const data = (await res.json()) as GeminiResponsePayload;
      const text =
        data.candidates?.[0]?.content?.parts
          ?.map((p) => p.text ?? "")
          .join("") ?? "";
      return {
        text,
        provider: this.id,
        model,
        usage: mapUsage(data.usageMetadata),
        latencyMs: Math.round(performance.now() - started),
        finishReason: data.candidates?.[0]?.finishReason,
      };
    } catch (err) {
      if (err instanceof GenerationError) throw err;
      if (linked.didTimeout()) {
        throw new GenerationError({
          message: `Gemini request timed out after ${timeoutMs}ms`,
          code: "TIMEOUT",
          provider: this.id,
          retryable: true,
          cause: err,
        });
      }
      if (request.signal?.aborted) {
        throw new GenerationError({
          message: "Gemini request aborted by caller",
          code: "ABORTED",
          provider: this.id,
          retryable: false,
          cause: err,
        });
      }
      throw new GenerationError({
        message: err instanceof Error ? err.message : String(err),
        code: "UNAVAILABLE",
        provider: this.id,
        retryable: true,
        cause: err,
      });
    } finally {
      linked.cleanup();
    }
  }

  async *stream(
    request: GenerationRequest,
  ): AsyncIterable<GenerationStreamChunk> {
    const apiKey = this.getApiKey();
    const model = request.model ?? this.defaultModel;
    const timeoutMs = request.timeoutMs ?? DEFAULT_GENERATION_TIMEOUT_MS;
    const linked = createLinkedAbortSignal(timeoutMs, request.signal);

    try {
      const url = `${this.apiBase}/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`;
      const res = await this.fetchFn(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey,
        },
        body: JSON.stringify(buildGeminiBody(request)),
        signal: linked.signal,
      });

      if (!res.ok || !res.body) {
        const bodyText = await res.text().catch(() => "");
        throw classifyHttpError(this.id, res.status, bodyText, res.headers);
      }

      for await (const payload of parseSseDataLines(res.body)) {
        const parsed = JSON.parse(payload) as GeminiResponsePayload;
        const delta =
          parsed.candidates?.[0]?.content?.parts
            ?.map((p) => p.text ?? "")
            .join("") ?? "";
        const finishReason = parsed.candidates?.[0]?.finishReason;
        const usage = mapUsage(parsed.usageMetadata);
        if (delta || finishReason || usage) {
          yield {
            delta,
            done: Boolean(finishReason),
            finishReason,
            usage,
            provider: this.id,
            model,
          };
        }
      }
    } catch (err) {
      if (err instanceof GenerationError) throw err;
      if (linked.didTimeout()) {
        throw new GenerationError({
          message: `Gemini stream timed out after ${timeoutMs}ms`,
          code: "TIMEOUT",
          provider: this.id,
          retryable: true,
          cause: err,
        });
      }
      if (request.signal?.aborted) {
        throw new GenerationError({
          message: "Gemini stream aborted by caller",
          code: "ABORTED",
          provider: this.id,
          retryable: false,
          cause: err,
        });
      }
      throw new GenerationError({
        message: err instanceof Error ? err.message : String(err),
        code: "UNAVAILABLE",
        provider: this.id,
        retryable: true,
        cause: err,
      });
    } finally {
      linked.cleanup();
    }
  }
}
