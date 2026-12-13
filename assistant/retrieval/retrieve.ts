import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { BoundedTtlCache } from "../cache/lru.ts";
import {
  createEmbeddingProvider,
  resolveEmbeddingArtifactPaths,
} from "../embeddings/factory.ts";
import type { EmbeddingProvider } from "../embeddings/interface.ts";
import { sha256Canonical } from "../ingestion/normalize.ts";
import { validateKnowledgeChunk, type KnowledgeChunk } from "../ingestion/schema.ts";
import { sharedTelemetry } from "../security/telemetry.ts";
import { BM25Index } from "./bm25.ts";
import { selectContext } from "./context.ts";
import { reciprocalRankFusion } from "./fusion.ts";
import { SemanticIndex } from "./semantic.ts";
import type {
  RankedCandidate,
  RetrievalFilters,
  RetrievalMode,
  RetrievalQueryOptions,
  RetrievalResponse,
  RetrievedChunkResult,
} from "./types.ts";

export interface RetrieverConfig {
  indexDir?: string;
  provider?: EmbeddingProvider;
}

function filterChunkIds(
  chunks: KnowledgeChunk[],
  filters?: RetrievalFilters,
): Set<string> | undefined {
  if (!filters) return undefined;
  const hasCat = filters.categories && filters.categories.length > 0;
  const hasTech = filters.technologies && filters.technologies.length > 0;
  const hasRepo = Boolean(filters.projectOrRepo);
  const hasRepos = Boolean(
    filters.projectOrRepos && filters.projectOrRepos.length > 0,
  );
  if (!hasCat && !hasTech && !hasRepo && !hasRepos) return undefined;

  const techSet = hasTech
    ? new Set(filters.technologies!.map((t) => t.toLowerCase()))
    : null;
  const repoLower = filters.projectOrRepo?.toLowerCase();
  const repoSet = hasRepos
    ? new Set(filters.projectOrRepos!.map((r) => r.toLowerCase()))
    : null;

  const ids = new Set<string>();
  for (const c of chunks) {
    if (hasCat && !filters.categories!.includes(c.category)) continue;
    if (
      techSet &&
      !c.technologies.some((t) => techSet.has(t.toLowerCase()))
    ) {
      continue;
    }
    if (
      repoLower &&
      c.metadata.projectOrRepo?.toLowerCase() !== repoLower
    ) {
      continue;
    }
    if (
      repoSet &&
      (!c.metadata.projectOrRepo ||
        !repoSet.has(c.metadata.projectOrRepo.toLowerCase()))
    ) {
      continue;
    }
    ids.add(c.id);
  }
  return ids;
}

export class HybridRetriever {
  readonly chunks: KnowledgeChunk[];
  readonly corpusHash: string;
  private readonly chunkMap: Map<string, KnowledgeChunk>;
  private readonly bm25: BM25Index;
  private readonly indexDir: string;
  private readonly retrievalCache = new BoundedTtlCache<RetrievalResponse>({
    maxEntries: 256,
    ttlMs: 15 * 60_000,
  });
  private provider: EmbeddingProvider | null;
  private semanticIndex: SemanticIndex | null = null;
  private semanticLoadError: string | null = null;

  constructor(config: RetrieverConfig = {}) {
    this.indexDir =
      config.indexDir ?? path.join(process.cwd(), "assistant", "index");
    const chunksPath = path.join(this.indexDir, "chunks.json");
    if (!fs.existsSync(chunksPath)) {
      throw new Error(
        `Missing chunks index at ${chunksPath}. Run \`pnpm assistant:index\`.`,
      );
    }

    const chunksRaw = fs.readFileSync(chunksPath, "utf8");
    const parsed = JSON.parse(chunksRaw) as KnowledgeChunk[];
    for (const c of parsed) validateKnowledgeChunk(c);

    this.corpusHash = sha256Canonical(chunksRaw);
    this.chunks = parsed;
    this.chunkMap = new Map(parsed.map((c) => [c.id, c]));
    this.bm25 = new BM25Index(parsed);
    this.provider = config.provider ?? null;
  }

  private async getSemanticIndex(): Promise<SemanticIndex> {
    if (this.semanticIndex) return this.semanticIndex;
    if (this.semanticLoadError) {
      throw new Error(this.semanticLoadError);
    }
    try {
      const provider =
        this.provider ?? (await createEmbeddingProvider());
      this.provider = provider;
      const { binPath, manifestPath } = resolveEmbeddingArtifactPaths(
        this.indexDir,
        provider.config,
      );
      this.semanticIndex = SemanticIndex.fromFiles(
        this.chunks,
        binPath,
        manifestPath,
        provider,
      );
      return this.semanticIndex;
    } catch (err) {
      this.semanticLoadError =
        err instanceof Error ? err.message : String(err);
      throw err;
    }
  }

  private toResult(
    chunkId: string,
    mode: RetrievalMode,
    rank: number,
    scores: {
      lexicalRank?: number;
      lexicalScore?: number;
      semanticRank?: number;
      semanticScore?: number;
      fusionScore?: number;
    },
  ): RetrievedChunkResult {
    const chunk = this.chunkMap.get(chunkId)!;
    return {
      chunkId: chunk.id,
      parentDocumentId: chunk.parentDocumentId,
      sectionHeading: chunk.sectionHeading,
      content: chunk.content,
      sourceReference: chunk.sourceReference,
      category: chunk.category,
      technologies: chunk.technologies,
      metadata: chunk.metadata,
      approxTokens: chunk.approxTokens,
      mode,
      finalRank: rank,
      ...scores,
    };
  }

  async retrieve(
    query: string,
    options: RetrievalQueryOptions = {},
  ): Promise<RetrievalResponse> {
    const tTotal0 = performance.now();
    const requestedMode: RetrievalMode = options.mode ?? "hybrid";
    const topK = options.topK ?? 6;
    const lexicalTopK = options.lexicalTopK ?? Math.max(topK * 4, 16);
    const semanticTopK = options.semanticTopK ?? Math.max(topK * 4, 16);
    const allowedIds = filterChunkIds(this.chunks, options.filters);

    if (!query.trim()) {
      return {
        query,
        requestedMode,
        actualMode: requestedMode,
        strategyUsed: "hybrid",
        degraded: false,
        insufficientEvidence: true,
        evidenceStrength: "insufficient",
        topicRelevance: "none",
        answerSufficiency: "insufficient",
        results: [],
        candidateChunkIds: [],
        contextText: "",
        totalContextTokens: 0,
        timings: {
          lexicalMs: 0,
          embeddingInitMs: 0,
          queryEmbeddingMs: 0,
          similarityMs: 0,
          fusionMs: 0,
          contextSelectionMs: 0,
          totalMs: Math.round(performance.now() - tTotal0),
        },
      };
    }

    const cacheKey = `${this.corpusHash}:${requestedMode}:${options.strategy ?? "auto"}:${topK}:${this.provider?.config.modelId ?? process.env.EMBEDDING_PROVIDER ?? "local"}:${JSON.stringify(options.filters ?? {})}:${query.trim().toLowerCase()}`;
    const cached = this.retrievalCache.get(cacheKey);
    if (cached) {
      sharedTelemetry.recordCacheHit("retrieval");
      return cached;
    }
    sharedTelemetry.recordCacheMiss("retrieval");

    let lexicalMs = 0;
    let lexicalCandidates: RankedCandidate[] = [];
    if (requestedMode === "lexical" || requestedMode === "hybrid") {
      const tLex0 = performance.now();
      lexicalCandidates = this.bm25.search(query, lexicalTopK, allowedIds);
      lexicalMs = Math.round(performance.now() - tLex0);
    }

    let embeddingInitMs = 0;
    let queryEmbeddingMs = 0;
    let similarityMs = 0;
    let semanticCandidates: RankedCandidate[] = [];
    let degraded = false;
    let degradedReason: string | undefined;
    let actualMode: RetrievalMode = requestedMode;

    if (requestedMode === "semantic" || requestedMode === "hybrid") {
      try {
        const sem = await this.getSemanticIndex();
        const isHostedEmbed =
          sem.manifest.embeddingConfig.providerName === "google-gemini";
        const res = await sem.search(
          query,
          semanticTopK,
          allowedIds,
          isHostedEmbed && options.consumeProviderBudget
            ? () => options.consumeProviderBudget!("embedding")
            : undefined,
        );
        semanticCandidates = res.candidates;
        embeddingInitMs = res.initMs;
        queryEmbeddingMs = res.queryEmbeddingMs;
        similarityMs = res.similarityMs;
      } catch (err) {
        degraded = true;
        degradedReason = err instanceof Error ? err.message : String(err);
        actualMode = "lexical";
        if (requestedMode === "semantic") {
          const tLex0 = performance.now();
          lexicalCandidates = this.bm25.search(query, lexicalTopK, allowedIds);
          lexicalMs = Math.round(performance.now() - tLex0);
        }
      }
    }

    let fusionMs = 0;
    let rawResults: RetrievedChunkResult[] = [];

    if (actualMode === "lexical") {
      rawResults = lexicalCandidates.slice(0, topK).map((c) =>
        this.toResult(c.chunkId, "lexical", c.rank, {
          lexicalRank: c.rank,
          lexicalScore: c.score,
        }),
      );
    } else if (actualMode === "semantic") {
      rawResults = semanticCandidates.slice(0, topK).map((c) =>
        this.toResult(c.chunkId, "semantic", c.rank, {
          semanticRank: c.rank,
          semanticScore: c.score,
        }),
      );
    } else {
      const tFus0 = performance.now();
      const useAdaptive = options.adaptive ?? true;
      const hasExactTechSignal =
        /#\d{2,5}/.test(query) ||
        /\b[A-Z]{2,}_[A-Z0-9_]+\b/.test(query) ||
        /\b(C\+\+|C#|STFT|RSA-2048|AES-256-GCM|EchoID|InkRush|Oxynote|answerLoops|Anatomy|Shat)\b/i.test(
          query,
        );

      const rrfK = options.rrfK ?? (useAdaptive && hasExactTechSignal ? 20 : 40);
      const lexicalWeight =
        options.lexicalWeight ?? (useAdaptive && hasExactTechSignal ? 1.6 : 1.2);
      const semanticWeight =
        options.semanticWeight ?? (useAdaptive && hasExactTechSignal ? 0.8 : 1.0);

      const fused = reciprocalRankFusion(
        lexicalCandidates,
        semanticCandidates,
        {
          k: rrfK,
          lexicalWeight,
          semanticWeight,
          topK: Math.max(topK * 3, 15),
        },
      );
      fusionMs = Math.round(performance.now() - tFus0);
      rawResults = fused.map((f) =>
        this.toResult(f.chunkId, "hybrid", f.finalRank, {
          lexicalRank: f.lexicalRank,
          lexicalScore: f.lexicalScore,
          semanticRank: f.semanticRank,
          semanticScore: f.semanticScore,
          fusionScore: f.fusionScore,
        }),
      );
    }

    const tCtx0 = performance.now();
    const ctx = selectContext(rawResults, this.chunkMap, {
      query,
      strategy: options.strategy,
      isBroadOverview: options.isBroadOverview,
      maxContextTokens: options.maxContextTokens,
      maxFullContextCorpusTokens: options.maxFullContextCorpusTokens,
      maxFullContextTokens: options.maxFullContextTokens,
      maxChunksPerDocument: options.maxChunksPerDocument,
      minSemanticScore: options.minSemanticScore,
      allChunks: this.chunks,
      allowedChunkIds: allowedIds,
    });
    const contextSelectionMs = Math.round(performance.now() - tCtx0);

    const results =
      ctx.strategyUsed === "full_context"
        ? ctx.selected
        : ctx.selected.slice(0, topK);

    const response: RetrievalResponse = {
      query,
      requestedMode,
      actualMode,
      strategyUsed: ctx.strategyUsed,
      degraded,
      degradedReason,
      insufficientEvidence: ctx.insufficientEvidence,
      evidenceStrength: ctx.evidenceStrength,
      topicRelevance: ctx.topicRelevance,
      answerSufficiency: ctx.answerSufficiency,
      results,
      candidateChunkIds: rawResults.map((r) => r.chunkId),
      contextText: ctx.contextText,
      totalContextTokens: ctx.totalContextTokens,
      timings: {
        lexicalMs,
        embeddingInitMs,
        queryEmbeddingMs,
        similarityMs,
        fusionMs,
        contextSelectionMs,
        totalMs: Math.round(performance.now() - tTotal0),
      },
    };

    if (degraded) {
      sharedTelemetry.recordDegradedRetrieval();
    } else {
      this.retrievalCache.set(cacheKey, response);
    }

    return response;
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
) {
  const { loadLocalEnv } = await import(/*turbopackIgnore: true*/ "../env.ts");
  loadLocalEnv();
  const args = process.argv.slice(2);
  let mode: RetrievalMode = "hybrid";
  const queryParts: string[] = [];

  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--mode" && args[i + 1]) {
      const m = args[++i] as RetrievalMode;
      if (m === "lexical" || m === "semantic" || m === "hybrid") mode = m;
    } else {
      queryParts.push(args[i]);
    }
  }

  const query = queryParts.join(" ").trim();
  if (!query) {
    console.error(
      'Usage: pnpm assistant:search "<query>" [--mode lexical|semantic|hybrid]',
    );
    process.exit(1);
  }

  const retriever = new HybridRetriever();
  retriever
    .retrieve(query, { mode, topK: 5 })
    .then((res) => {
      console.log(
        `Query: "${res.query}" | requested=${res.requestedMode} actual=${res.actualMode} degraded=${res.degraded} insufficientEvidence=${res.insufficientEvidence}`,
      );
      if (res.degradedReason) {
        console.log(`Degraded reason: ${res.degradedReason}`);
      }
      console.log(
        `Timings (ms): total=${res.timings.totalMs} lexical=${res.timings.lexicalMs} init=${res.timings.embeddingInitMs} embed=${res.timings.queryEmbeddingMs} sim=${res.timings.similarityMs} fusion=${res.timings.fusionMs} ctx=${res.timings.contextSelectionMs}`,
      );
      for (const r of res.results) {
        console.log(
          `#${r.finalRank} ${r.chunkId} [${r.sectionHeading}] (${r.sourceReference}) | lex=${r.lexicalRank ?? "-"}(${r.lexicalScore?.toFixed(3) ?? "-"}) sem=${r.semanticRank ?? "-"}(${r.semanticScore?.toFixed(3) ?? "-"}) rrf=${r.fusionScore?.toFixed(4) ?? "-"}`,
        );
      }
      console.log(`\nContext (~${res.totalContextTokens} tokens):\n${res.contextText}`);
    })
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
