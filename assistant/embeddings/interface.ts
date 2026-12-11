export type PoolingStrategy = "mean" | "cls" | "none";

export interface EmbeddingConfig {
  providerName: string;
  modelId: string;
  revision: string;
  dimensions: number;
  pooling: PoolingStrategy;
  normalize: boolean;
  dtype: "fp32" | "fp16" | "q8";
  queryPrefix: string;
  documentPrefix: string;
}

export interface EmbeddingProvider {
  readonly config: EmbeddingConfig;
  init(): Promise<number>;
  embedDocument(text: string): Promise<Float32Array>;
  embedDocuments(texts: string[]): Promise<Float32Array[]>;
  embedQuery(query: string): Promise<Float32Array>;
}

export interface EmbeddingsManifest {
  schemaVersion: string;
  indexFormatVersion: string;
  chunkIndexHash: string;
  embeddingConfig: EmbeddingConfig;
  chunkCount: number;
  dimensions: number;
  vectorByteLength: number;
  chunkIds: string[];
  chunkHashes: Record<string, string>;
  generatedAt: string;
}
