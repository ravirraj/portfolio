import type { EmbeddingConfig } from "./interface.ts";

/**
 * Selected real embedding model: Xenova/paraphrase-multilingual-MiniLM-L12-v2 (q8).
 * - License: Apache-2.0
 * - Dimensions: 384 (L2-normalized)
 * - Multilingual: supports English, informal English, and Hinglish queries
 * - No API key or external vector DB required.
 */
export const DEFAULT_EMBEDDING_CONFIG: EmbeddingConfig = {
  providerName: "transformers-js",
  modelId: "Xenova/paraphrase-multilingual-MiniLM-L12-v2",
  revision: "main",
  dimensions: 384,
  pooling: "mean",
  normalize: true,
  dtype: "q8",
  queryPrefix: "",
  documentPrefix: "",
};

export function embeddingConfigKey(cfg: EmbeddingConfig): string {
  return JSON.stringify({
    providerName: cfg.providerName,
    modelId: cfg.modelId,
    revision: cfg.revision,
    dimensions: cfg.dimensions,
    pooling: cfg.pooling,
    normalize: cfg.normalize,
    dtype: cfg.dtype,
    queryPrefix: cfg.queryPrefix,
    documentPrefix: cfg.documentPrefix,
  });
}
