import fs from "node:fs";
import path from "node:path";
import {
  DEFAULT_EMBEDDING_CONFIG,
  GEMINI_EMBEDDING_CONFIG,
  modelArtifactSlug,
} from "./config.ts";
import { GeminiEmbeddingProvider } from "./hosted-gemini.ts";
import type { EmbeddingConfig, EmbeddingProvider } from "./interface.ts";

export type ProviderKind = "local" | "gemini";

export interface EmbeddingArtifactPaths {
  binPath: string;
  manifestPath: string;
}

/**
 * Resolves model-isolated embedding artifact paths so incompatible embedding
 * spaces (e.g. 384d local MiniLM vs 768d hosted Gemini) are never mixed.
 */
export function resolveEmbeddingArtifactPaths(
  indexDir: string,
  config: EmbeddingConfig,
): EmbeddingArtifactPaths {
  const slug = modelArtifactSlug(config.modelId);
  const isolatedBin = path.join(indexDir, `embeddings.${slug}.bin`);
  const isolatedManifest = path.join(
    indexDir,
    `embeddings-manifest.${slug}.json`,
  );

  if (
    config.modelId === DEFAULT_EMBEDDING_CONFIG.modelId &&
    !fs.existsSync(isolatedBin)
  ) {
    return {
      binPath: path.join(indexDir, "embeddings.bin"),
      manifestPath: path.join(indexDir, "embeddings-manifest.json"),
    };
  }

  return {
    binPath: isolatedBin,
    manifestPath: isolatedManifest,
  };
}

export async function createEmbeddingProvider(
  kind?: ProviderKind,
): Promise<EmbeddingProvider> {
  const resolved =
    kind ??
    (process.env.EMBEDDING_PROVIDER === "gemini" ? "gemini" : "local");

  if (resolved === "gemini") {
    return new GeminiEmbeddingProvider({ config: GEMINI_EMBEDDING_CONFIG });
  }

  const { TransformersEmbeddingProvider } = await import(
    /*turbopackIgnore: true*/ "./provider.ts"
  );
  return new TransformersEmbeddingProvider(DEFAULT_EMBEDDING_CONFIG);
}
