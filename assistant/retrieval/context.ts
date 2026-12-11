import type { KnowledgeChunk } from "../ingestion/schema.ts";
import type { RetrievedChunkResult } from "./types.ts";

export interface ContextSelectionOptions {
  maxContextTokens?: number;
  maxChunksPerDocument?: number;
  minSemanticScore?: number;
}

export interface ContextSelectionResult {
  selected: RetrievedChunkResult[];
  contextText: string;
  totalContextTokens: number;
  insufficientEvidence: boolean;
}

function tokenJaccard(a: string, b: string): number {
  const setA = new Set(a.toLowerCase().split(/\s+/).filter(Boolean));
  const setB = new Set(b.toLowerCase().split(/\s+/).filter(Boolean));
  if (setA.size === 0 || setB.size === 0) return 0;
  let intersection = 0;
  for (const tok of setA) {
    if (setB.has(tok)) intersection++;
  }
  return intersection / (setA.size + setB.size - intersection);
}

/**
 * Selects diverse, non-redundant evidence within the token budget and
 * flags insufficient evidence when neither lexical nor semantic signals support a match.
 */
export function selectContext(
  candidates: RetrievedChunkResult[],
  chunkMap: Map<string, KnowledgeChunk>,
  options: ContextSelectionOptions = {},
): ContextSelectionResult {
  const maxTokens = options.maxContextTokens ?? 1200;
  const maxPerDoc = options.maxChunksPerDocument ?? 2;
  const minSemanticScore = options.minSemanticScore ?? 0.28;

  if (candidates.length === 0) {
    return {
      selected: [],
      contextText: "",
      totalContextTokens: 0,
      insufficientEvidence: true,
    };
  }

  // Filter out weak semantic-only noise when no lexical signal exists.
  const meaningful = candidates.filter((c) => {
    const hasLexical = (c.lexicalScore ?? 0) > 0;
    const hasSemantic = (c.semanticScore ?? 0) >= minSemanticScore;
    if (c.mode === "lexical") return hasLexical;
    if (c.mode === "semantic") return hasSemantic;
    return hasLexical || hasSemantic;
  });

  if (meaningful.length === 0) {
    return {
      selected: [],
      contextText: "",
      totalContextTokens: 0,
      insufficientEvidence: true,
    };
  }

  const selected: RetrievedChunkResult[] = [];
  const docCounts = new Map<string, number>();
  let totalTokens = 0;

  // Pass 1: enforce per-document diversity cap and near-duplicate suppression.
  for (const item of meaningful) {
    if (totalTokens + item.approxTokens > maxTokens && selected.length > 0) {
      continue;
    }

    const docCount = docCounts.get(item.parentDocumentId) ?? 0;
    if (docCount >= maxPerDoc) continue;

    const rawChunk = chunkMap.get(item.chunkId);
    const norm = rawChunk?.normalizedText ?? item.content;
    const isDuplicate = selected.some((s) => {
      const sNorm = chunkMap.get(s.chunkId)?.normalizedText ?? s.content;
      return tokenJaccard(norm, sNorm) >= 0.85;
    });
    if (isDuplicate) continue;

    selected.push({ ...item, finalRank: selected.length + 1 });
    docCounts.set(item.parentDocumentId, docCount + 1);
    totalTokens += item.approxTokens;
  }

  const contextText = selected
    .map(
      (c, i) =>
        `[${i + 1}] (${c.chunkId} | ${c.sourceReference})\n${c.content}`,
    )
    .join("\n\n---\n\n");

  return {
    selected,
    contextText,
    totalContextTokens: totalTokens,
    insufficientEvidence: selected.length === 0,
  };
}
