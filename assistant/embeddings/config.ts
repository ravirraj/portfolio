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
  revision: "2c4055b12046f11709e9df2c122e59ffbdc2f900",
  dimensions: 384,
  pooling: "mean",
  normalize: true,
  dtype: "q8",
  queryPrefix: "",
  documentPrefix: "",
};

/**
 * Production-compatible hosted free-tier embedding configuration (Google Gemini API).
 * Free tier: 100 RPM, 30,000 TPM, 1,000 RPD; max 2,048 tokens/request.
 * Requires GEMINI_API_KEY; zero ONNX runtime dependencies.
 */
export const GEMINI_EMBEDDING_CONFIG: EmbeddingConfig = {
  providerName: "google-gemini",
  modelId: "gemini-embedding-001",
  revision: "v1beta",
  dimensions: 768,
  pooling: "none",
  normalize: true,
  dtype: "fp32",
  queryPrefix: "",
  documentPrefix: "",
};

export function modelArtifactSlug(modelId: string): string {
  return modelId.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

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
