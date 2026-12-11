import type { ChunkMetadata, DocumentCategory } from "../ingestion/schema.ts";

export type RetrievalMode = "lexical" | "semantic" | "hybrid";

export interface RetrievalFilters {
  categories?: DocumentCategory[];
  technologies?: string[];
  projectOrRepo?: string;
}

export interface RetrievalQueryOptions {
  mode?: RetrievalMode;
  topK?: number;
  lexicalTopK?: number;
  semanticTopK?: number;
  rrfK?: number;
  lexicalWeight?: number;
  semanticWeight?: number;
  maxContextTokens?: number;
  minSemanticScore?: number;
  filters?: RetrievalFilters;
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
  degraded: boolean;
  degradedReason?: string;
  insufficientEvidence: boolean;
  results: RetrievedChunkResult[];
  contextText: string;
  totalContextTokens: number;
  timings: RetrievalTimings;
}
