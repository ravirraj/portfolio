import os from "node:os";
import path from "node:path";
import { DEFAULT_EMBEDDING_CONFIG } from "./config.ts";
import type { EmbeddingConfig, EmbeddingProvider } from "./interface.ts";
import { assertValidVector } from "./similarity.ts";

interface FeatureExtractionOutput {
  data: Float32Array | number[];
  dims: number[];
}

type FeatureExtractionPipeline = (
  texts: string | string[],
  options: { pooling: string; normalize: boolean },
) => Promise<FeatureExtractionOutput>;

export class TransformersEmbeddingProvider implements EmbeddingProvider {
  readonly config: EmbeddingConfig;
  private extractorPromise: Promise<FeatureExtractionPipeline> | null = null;
  private initLatencyMs: number | null = null;

  constructor(config: EmbeddingConfig = DEFAULT_EMBEDDING_CONFIG) {
    this.config = config;
  }

  async init(): Promise<number> {
    if (this.initLatencyMs !== null && this.extractorPromise) {
      await this.extractorPromise;
      return 0;
    }

    const t0 = performance.now();
    this.extractorPromise = (async () => {
      const { env, pipeline } = await import("@huggingface/transformers");
      // Keep cache path short (avoids Windows MAX_PATH 260-char limit in onnxruntime-node)
      // and outside node_modules/.
      env.cacheDir = path.join(os.homedir(), ".cache", "hf-transformers");
      const ext = await pipeline("feature-extraction", this.config.modelId, {
        dtype: this.config.dtype,
        revision: this.config.revision,
      });
      return ext as unknown as FeatureExtractionPipeline;
    })();

    try {
      await this.extractorPromise;
      this.initLatencyMs = Math.round(performance.now() - t0);
      return this.initLatencyMs;
    } catch (err) {
      this.extractorPromise = null;
      this.initLatencyMs = null;
      throw err;
    }
  }

  private async embedBatchInternal(texts: string[]): Promise<Float32Array[]> {
    if (texts.length === 0) return [];
    await this.init();
    const extractor = await this.extractorPromise!;

    const output = await extractor(texts, {
      pooling: this.config.pooling,
      normalize: this.config.normalize,
    });

    const dims = this.config.dimensions;
    const raw = output.data;
    const expectedLen = texts.length * dims;
    if (raw.length !== expectedLen) {
      throw new Error(
        `Unexpected embedding output length: expected ${expectedLen}, got ${raw.length}`,
      );
    }

    const vectors: Float32Array[] = [];
    for (let i = 0; i < texts.length; i++) {
      const slice = new Float32Array(
        raw.slice(i * dims, (i + 1) * dims),
      );
      assertValidVector(slice, dims, `embedding[${i}]`);
      vectors.push(slice);
    }
    return vectors;
  }

  async embedDocument(text: string): Promise<Float32Array> {
    const trimmed = text.trim();
    if (!trimmed) {
      throw new Error("Cannot embed empty document text");
    }
    const [vec] = await this.embedBatchInternal([
      `${this.config.documentPrefix}${trimmed}`,
    ]);
    return vec;
  }

  async embedDocuments(texts: string[]): Promise<Float32Array[]> {
    const prefixed = texts.map((t) => {
      const trimmed = t.trim();
      if (!trimmed) throw new Error("Cannot embed empty document text");
      return `${this.config.documentPrefix}${trimmed}`;
    });
    return this.embedBatchInternal(prefixed);
  }

  async embedQuery(query: string): Promise<Float32Array> {
    const trimmed = query.trim();
    if (!trimmed) {
      throw new Error("Cannot embed empty query");
    }
    const [vec] = await this.embedBatchInternal([
      `${this.config.queryPrefix}${trimmed}`,
    ]);
    return vec;
  }
}
