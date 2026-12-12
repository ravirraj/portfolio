import fs from "node:fs";
import { BoundedTtlCache } from "../cache/lru.ts";
import { validateEmbeddingsManifest } from "../embeddings/manifest.ts";
import { embeddingConfigKey } from "../embeddings/config.ts";
import type { EmbeddingProvider, EmbeddingsManifest } from "../embeddings/interface.ts";
import { assertValidVector, cosineSimilarity } from "../embeddings/similarity.ts";
import type { KnowledgeChunk } from "../ingestion/schema.ts";
import { sharedTelemetry } from "../security/telemetry.ts";
import type { RankedCandidate } from "./types.ts";

export interface SemanticSearchResult {
  candidates: RankedCandidate[];
  initMs: number;
  queryEmbeddingMs: number;
  similarityMs: number;
}

export class SemanticIndex {
  readonly manifest: EmbeddingsManifest;
  private readonly vectorsByChunkId = new Map<string, Float32Array>();
  private readonly provider: EmbeddingProvider;
  private readonly queryCache = new BoundedTtlCache<Float32Array>({
    maxEntries: 256,
    ttlMs: 30 * 60_000,
  });

  constructor(
    chunks: KnowledgeChunk[],
    manifest: EmbeddingsManifest,
    packedVectors: Float32Array,
    provider: EmbeddingProvider,
  ) {
    validateEmbeddingsManifest(manifest, provider.config.dimensions);

    if (
      embeddingConfigKey(manifest.embeddingConfig) !==
      embeddingConfigKey(provider.config)
    ) {
      throw new Error(
        `Embedding config mismatch: index uses ${manifest.embeddingConfig.modelId}, provider uses ${provider.config.modelId}`,
      );
    }

    if (manifest.chunkCount !== chunks.length) {
      throw new Error(
        `Stale embeddings index: manifest has ${manifest.chunkCount} chunks, index has ${chunks.length}`,
      );
    }

    const dims = manifest.dimensions;
    if (packedVectors.length !== chunks.length * dims) {
      throw new Error("Embeddings binary length mismatch");
    }

    const chunkMap = new Map(chunks.map((c) => [c.id, c]));
    for (let i = 0; i < manifest.chunkIds.length; i++) {
      const id = manifest.chunkIds[i];
      const chunk = chunkMap.get(id);
      if (!chunk) {
        throw new Error(`Stale embeddings index: unknown chunk ${id}`);
      }
      if (manifest.chunkHashes[id] !== chunk.contentHash) {
        throw new Error(`Stale embeddings index: hash mismatch for ${id}`);
      }
      const vec = packedVectors.slice(i * dims, (i + 1) * dims);
      assertValidVector(vec, dims, `document[${id}]`);
      this.vectorsByChunkId.set(id, vec);
    }

    this.manifest = manifest;
    this.provider = provider;
  }

  static fromFiles(
    chunks: KnowledgeChunk[],
    binPath: string,
    manifestPath: string,
    provider: EmbeddingProvider,
  ): SemanticIndex {
    if (!fs.existsSync(binPath) || !fs.existsSync(manifestPath)) {
      throw new Error("Precomputed embeddings artifacts not found");
    }
    const manifest = JSON.parse(
      fs.readFileSync(manifestPath, "utf8"),
    ) as EmbeddingsManifest;
    const buf = fs.readFileSync(binPath);
    const floats = new Float32Array(
      buf.buffer,
      buf.byteOffset,
      buf.byteLength / 4,
    );
    return new SemanticIndex(chunks, manifest, floats, provider);
  }

  async search(
    query: string,
    topK = 10,
    allowedChunkIds?: Set<string>,
    beforeEmbedQuery?: () => Promise<boolean>,
  ): Promise<SemanticSearchResult> {
    if (!query.trim() || topK <= 0) {
      return {
        candidates: [],
        initMs: 0,
        queryEmbeddingMs: 0,
        similarityMs: 0,
      };
    }

    const initMs = await this.provider.init();
    const tEmbed0 = performance.now();
    const embedKey = `${embeddingConfigKey(this.provider.config)}:${query.trim().toLowerCase()}`;
    const { value: queryVec, cacheHit } =
      await this.queryCache.getOrComputeInflight(embedKey, async () => {
        if (beforeEmbedQuery) {
          const allowed = await beforeEmbedQuery();
          if (!allowed) {
            throw new Error("Hosted embedding provider budget exhausted");
          }
        }
        return this.provider.embedQuery(query);
      });
    if (cacheHit) {
      sharedTelemetry.recordCacheHit("embedding");
    } else {
      sharedTelemetry.recordCacheMiss("embedding");
    }
    const queryEmbeddingMs = Math.round(performance.now() - tEmbed0);
    assertValidVector(queryVec, this.manifest.dimensions, "query");

    const tSim0 = performance.now();
    const scored: { chunkId: string; score: number }[] = [];

    for (const [chunkId, docVec] of this.vectorsByChunkId.entries()) {
      if (allowedChunkIds && !allowedChunkIds.has(chunkId)) continue;
      const score = cosineSimilarity(queryVec, docVec);
      scored.push({ chunkId, score });
    }

    scored.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return a.chunkId.localeCompare(b.chunkId);
    });

    const top = scored.slice(0, topK).map((item, idx) => ({
      chunkId: item.chunkId,
      rank: idx + 1,
      score: item.score,
    }));
    const similarityMs = Math.round(performance.now() - tSim0);

    return {
      candidates: top,
      initMs,
      queryEmbeddingMs,
      similarityMs,
    };
  }
}
