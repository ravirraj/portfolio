import {
  DEFAULT_GENERATION_TIMEOUT_MS,
  DEFAULT_MAX_OUTPUT_TOKENS,
  DEFAULT_TEMPERATURE,
  GROQ_API_URL,
  GROQ_DEFAULT_MODEL,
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

export interface GroqProviderOptions {
  apiKey?: string;
  model?: string;
  apiUrl?: string;
  fetchFn?: typeof fetch;
}

interface GroqChatResponse {
  choices?: Array<{
    message?: { content?: string | null };
    finish_reason?: string | null;
  }>;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
  };
}

interface GroqStreamEvent {
  choices?: Array<{
    delta?: { content?: string | null };
    finish_reason?: string | null;
  }>;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
  };
  x_groq?: {
    usage?: {
      prompt_tokens?: number;
      completion_tokens?: number;
      total_tokens?: number;
    };
  };
}

function mapUsage(raw?: {
  prompt_tokens?: number;
  completion_tokens?: number;
  total_tokens?: number;
}): TokenUsage | undefined {
  if (!raw) return undefined;
  return {
    inputTokens: raw.prompt_tokens,
    outputTokens: raw.completion_tokens,
    totalTokens: raw.total_tokens,
  };
}

export class GroqGenerationProvider implements GenerationProvider {
  readonly id = "groq" as const;
  readonly defaultModel: string;
  private readonly apiKeyOverride?: string;
  private readonly apiUrl: string;
  private readonly fetchFn: typeof fetch;

  constructor(options: GroqProviderOptions = {}) {
    this.apiKeyOverride = options.apiKey;
    this.defaultModel =
      options.model ?? process.env.GROQ_GENERATION_MODEL ?? GROQ_DEFAULT_MODEL;
    this.apiUrl = options.apiUrl ?? GROQ_API_URL;
    this.fetchFn = options.fetchFn ?? fetch;
  }

  private getApiKey(): string {
    const key = this.apiKeyOverride ?? process.env.GROQ_API_KEY;
    if (!key || !key.trim()) {
      throw new GenerationError({
        message: "GROQ_API_KEY is not configured",
        code: "CONFIG_ERROR",
        provider: this.id,
        retryable: false,
      });
    }
    return key.trim();
  }

  isConfigured(): boolean {
    const key = this.apiKeyOverride ?? process.env.GROQ_API_KEY;
    return Boolean(key && key.trim().length > 0);
  }

  async generate(request: GenerationRequest): Promise<GenerationResult> {
    const apiKey = this.getApiKey();
    const model = request.model ?? this.defaultModel;
    const timeoutMs = request.timeoutMs ?? DEFAULT_GENERATION_TIMEOUT_MS;
    const started = performance.now();
    const linked = createLinkedAbortSignal(timeoutMs, request.signal);

    try {
      const res = await this.fetchFn(this.apiUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          messages: request.messages,
          temperature: request.temperature ?? DEFAULT_TEMPERATURE,
          max_tokens: request.maxTokens ?? DEFAULT_MAX_OUTPUT_TOKENS,
          ...(model.startsWith("openai/gpt-oss")
            ? { reasoning_effort: request.reasoningEffort ?? "low" }
            : {}),
          ...(request.responseFormat === "json"
            ? { response_format: { type: "json_object" } }
            : {}),
        }),
        signal: linked.signal,
      });

      if (!res.ok) {
        const bodyText = await res.text().catch(() => "");
        throw classifyHttpError(this.id, res.status, bodyText, res.headers);
      }

      const data = (await res.json()) as GroqChatResponse;
      const text = data.choices?.[0]?.message?.content ?? "";
      return {
        text,
        provider: this.id,
        model,
        usage: mapUsage(data.usage),
        latencyMs: Math.round(performance.now() - started),
        finishReason: data.choices?.[0]?.finish_reason ?? undefined,
      };
    } catch (err) {
      if (err instanceof GenerationError) throw err;
      if (linked.didTimeout()) {
        throw new GenerationError({
          message: `Groq request timed out after ${timeoutMs}ms`,
          code: "TIMEOUT",
          provider: this.id,
          retryable: true,
          cause: err,
        });
      }
      if (request.signal?.aborted) {
        throw new GenerationError({
          message: "Groq request aborted by caller",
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

    let res: Response;
    try {
      res = await this.fetchFn(this.apiUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          messages: request.messages,
          temperature: request.temperature ?? DEFAULT_TEMPERATURE,
          max_tokens: request.maxTokens ?? DEFAULT_MAX_OUTPUT_TOKENS,
          ...(model.startsWith("openai/gpt-oss")
            ? { reasoning_effort: request.reasoningEffort ?? "low" }
            : {}),
          stream: true,
          stream_options: { include_usage: true },
        }),
        signal: linked.signal,
      });

      if (!res.ok || !res.body) {
        const bodyText = await res.text().catch(() => "");
        throw classifyHttpError(this.id, res.status, bodyText, res.headers);
      }

      for await (const payload of parseSseDataLines(res.body)) {
        let parsed: GroqStreamEvent;
        try {
          parsed = JSON.parse(payload) as GroqStreamEvent;
        } catch {
          continue;
        }
        const delta = parsed.choices?.[0]?.delta?.content ?? "";
        const finishReason = parsed.choices?.[0]?.finish_reason ?? undefined;
        const usage = mapUsage(parsed.usage ?? parsed.x_groq?.usage);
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
          message: `Groq stream timed out after ${timeoutMs}ms`,
          code: "TIMEOUT",
          provider: this.id,
          retryable: true,
          cause: err,
        });
      }
      if (request.signal?.aborted) {
        throw new GenerationError({
          message: "Groq stream aborted by caller",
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
