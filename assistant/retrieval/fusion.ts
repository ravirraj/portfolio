import type { FusedCandidate, RankedCandidate } from "./types.ts";

export interface RRFOptions {
  k?: number;
  lexicalWeight?: number;
  semanticWeight?: number;
  topK?: number;
}

/**
 * Reciprocal Rank Fusion:
 * RRF(d) = sum_i(weight_i / (k + rank_i(d)))
 * Uses 1-based ranks and deterministic tie-breaking.
 */
export function reciprocalRankFusion(
  lexicalResults: RankedCandidate[],
  semanticResults: RankedCandidate[],
  options: RRFOptions = {},
): FusedCandidate[] {
  const k = options.k ?? 60;
  const lexicalWeight = options.lexicalWeight ?? 1;
  const semanticWeight = options.semanticWeight ?? 1;

  if (k <= 0) {
    throw new Error("RRF k must be a positive number");
  }

  const byId = new Map<
    string,
    {
      fusionScore: number;
      lexicalRank?: number;
      lexicalScore?: number;
      semanticRank?: number;
      semanticScore?: number;
    }
  >();

  for (const item of lexicalResults) {
    const contrib = lexicalWeight / (k + item.rank);
    const existing = byId.get(item.chunkId);
    if (existing) {
      existing.fusionScore += contrib;
      existing.lexicalRank = item.rank;
      existing.lexicalScore = item.score;
    } else {
      byId.set(item.chunkId, {
        fusionScore: contrib,
        lexicalRank: item.rank,
        lexicalScore: item.score,
      });
    }
  }

  for (const item of semanticResults) {
    const contrib = semanticWeight / (k + item.rank);
    const existing = byId.get(item.chunkId);
    if (existing) {
      existing.fusionScore += contrib;
      existing.semanticRank = item.rank;
      existing.semanticScore = item.score;
    } else {
      byId.set(item.chunkId, {
        fusionScore: contrib,
        semanticRank: item.rank,
        semanticScore: item.score,
      });
    }
  }

  const sorted = Array.from(byId.entries())
    .map(([chunkId, data]) => ({ chunkId, ...data }))
    .sort((a, b) => {
      if (b.fusionScore !== a.fusionScore) {
        return b.fusionScore - a.fusionScore;
      }
      const bestRankA = Math.min(
        a.lexicalRank ?? Number.POSITIVE_INFINITY,
        a.semanticRank ?? Number.POSITIVE_INFINITY,
      );
      const bestRankB = Math.min(
        b.lexicalRank ?? Number.POSITIVE_INFINITY,
        b.semanticRank ?? Number.POSITIVE_INFINITY,
      );
      if (bestRankA !== bestRankB) {
        return bestRankA - bestRankB;
      }
      return a.chunkId.localeCompare(b.chunkId);
    });

  const limited =
    options.topK !== undefined ? sorted.slice(0, options.topK) : sorted;

  return limited.map((item, idx) => ({
    chunkId: item.chunkId,
    finalRank: idx + 1,
    fusionScore: item.fusionScore,
    lexicalRank: item.lexicalRank,
    lexicalScore: item.lexicalScore,
    semanticRank: item.semanticRank,
    semanticScore: item.semanticScore,
  }));
}
