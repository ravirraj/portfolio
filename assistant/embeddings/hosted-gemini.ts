import { GEMINI_EMBEDDING_CONFIG } from "./config.ts";
import type { EmbeddingConfig, EmbeddingProvider } from "./interface.ts";
import { assertValidVector, l2Normalize } from "./similarity.ts";

export interface GeminiProviderOptions {
  apiKey?: string;
  config?: EmbeddingConfig;
  timeoutMs?: number;
}

/**
 * Pure-fetch hosted embedding provider for Google Gemini API (`gemini-embedding-001`).
 * Zero native/ONNX dependencies — compatible with Vercel serverless functions.
 */
export class GeminiEmbeddingProvider implements EmbeddingProvider {
  readonly config: EmbeddingConfig;
  private readonly apiKey: string | undefined;
  private readonly timeoutMs: number;

  constructor(options: GeminiProviderOptions = {}) {
    this.config = options.config ?? GEMINI_EMBEDDING_CONFIG;
    this.apiKey = options.apiKey ?? process.env.GEMINI_API_KEY;
    this.timeoutMs = options.timeoutMs ?? 8000;
  }

  async init(): Promise<number> {
    if (!this.apiKey) {
      throw new Error(
        "GEMINI_API_KEY is not set; hosted Gemini embedding inference unavailable",
      );
    }
    return 0;
  }

  private async requestEmbedding(
    text: string,
    taskType: "RETRIEVAL_DOCUMENT" | "RETRIEVAL_QUERY",
  ): Promise<Float32Array> {
    await this.init();
    const trimmed = text.trim();
    if (!trimmed) {
      throw new Error("Cannot embed empty text");
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const url = `https://generativelanguage.googleapis.com/${this.config.revision}/models/${this.config.modelId}:embedContent`;
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": this.apiKey!,
        },
        body: JSON.stringify({
          content: { parts: [{ text: trimmed }] },
          taskType,
          outputDimensionality: this.config.dimensions,
        }),
        signal: controller.signal,
      });

      if (!res.ok) {
        const body = await res.text().catch(() => "");
        throw new Error(
          `Gemini embedContent failed (${res.status}): ${body.slice(0, 200)}`,
        );
      }

      const json = (await res.json()) as {
        embedding?: { values?: number[] };
      };
      const values = json.embedding?.values;
      if (!Array.isArray(values)) {
        throw new Error("Gemini embedContent returned missing embedding.values");
      }

      const vec = this.config.normalize
        ? l2Normalize(values)
        : new Float32Array(values);
      assertValidVector(vec, this.config.dimensions, "gemini-embedding");
      return vec;
    } finally {
      clearTimeout(timer);
    }
  }

  async embedDocument(text: string): Promise<Float32Array> {
    return this.requestEmbedding(
      `${this.config.documentPrefix}${text}`,
      "RETRIEVAL_DOCUMENT",
    );
  }

  async embedDocuments(texts: string[]): Promise<Float32Array[]> {
    const out: Float32Array[] = [];
    for (const t of texts) {
      out.push(await this.embedDocument(t));
    }
    return out;
  }

  async embedQuery(query: string): Promise<Float32Array> {
    return this.requestEmbedding(
      `${this.config.queryPrefix}${query}`,
      "RETRIEVAL_QUERY",
    );
  }
}
