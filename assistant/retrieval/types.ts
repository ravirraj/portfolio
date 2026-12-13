import type { ChunkMetadata, DocumentCategory } from "../ingestion/schema.ts";

export type RetrievalMode = "lexical" | "semantic" | "hybrid";

export type ContextStrategy = "direct_lookup" | "hybrid" | "full_context";

export type TopicRelevance = "high" | "moderate" | "low" | "none";

export type AnswerSufficiency =
  | "sufficient"
  | "partial"
  | "insufficient"
  | "unverified";

export type EvidenceStrength =
  | "strong"
  | "partial"
  | "ambiguous"
  | "insufficient"
  | "out-of-scope";

export interface RetrievalFilters {
  categories?: DocumentCategory[];
  technologies?: string[];
  projectOrRepo?: string;
  projectOrRepos?: string[];
}

export interface RetrievalQueryOptions {
  mode?: RetrievalMode;
  adaptive?: boolean;
  strategy?: ContextStrategy | "auto";
  /** Pre-resolved intent hint indicating a broad overview query. */
  isBroadOverview?: boolean;
  topK?: number;
  lexicalTopK?: number;
  semanticTopK?: number;
  rrfK?: number;
  lexicalWeight?: number;
  semanticWeight?: number;
  maxContextTokens?: number;
  maxFullContextCorpusTokens?: number;
  maxFullContextTokens?: number;
  maxChunksPerDocument?: number;
  minSemanticScore?: number;
  filters?: RetrievalFilters;
  /** Optional distributed upstream provider-call budget check for hosted query embeddings. */
  consumeProviderBudget?: (
    kind: "embedding" | "rewrite" | "generation" | "retry" | "failover",
  ) => Promise<boolean>;
}

export interface RankedCandidate {
  chunkId: string;
  rank: number; // 1-based
  score: number;
}

export interface FusedCandidate {
  chunkId: string;
  finalRank: number; // 1-based
  fusionScore: number;
  lexicalRank?: number;
  lexicalScore?: number;
  semanticRank?: number;
  semanticScore?: number;
}

export interface RetrievedChunkResult {
  chunkId: string;
  parentDocumentId: string;
  sectionHeading: string;
  content: string;
  sourceReference: string;
  category: DocumentCategory;
  technologies: string[];
  metadata: ChunkMetadata;
  approxTokens: number;
  mode: RetrievalMode;
  finalRank: number;
  lexicalRank?: number;
  lexicalScore?: number;
  semanticRank?: number;
  semanticScore?: number;
  fusionScore?: number;
}

export interface RetrievalTimings {
  lexicalMs: number;
  embeddingInitMs: number;
  queryEmbeddingMs: number;
  similarityMs: number;
  fusionMs: number;
  contextSelectionMs: number;
  totalMs: number;
}

export interface RetrievalResponse {
  query: string;
  requestedMode: RetrievalMode;
  actualMode: RetrievalMode;
  strategyUsed: ContextStrategy;
  degraded: boolean;
  degradedReason?: string;
  insufficientEvidence: boolean;
  evidenceStrength: EvidenceStrength;
  topicRelevance: TopicRelevance;
  answerSufficiency: AnswerSufficiency;
  results: RetrievedChunkResult[];
  candidateChunkIds: string[];
  contextText: string;
  totalContextTokens: number;
  timings: RetrievalTimings;
}
