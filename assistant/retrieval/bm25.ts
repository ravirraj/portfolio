import type { KnowledgeChunk } from "../ingestion/schema.ts";
import { tokenizeTechnicalText } from "./tokenizer.ts";
import type { RankedCandidate } from "./types.ts";

export interface BM25Options {
  k1?: number;
  b?: number;
  headingWeight?: number;
  entityWeight?: number;
  bodyWeight?: number;
}

interface IndexedDoc {
  chunk: KnowledgeChunk;
  termFreqs: Map<string, number>;
  length: number;
}

export class BM25Index {
  private readonly k1: number;
  private readonly b: number;
  private readonly docs: IndexedDoc[] = [];
  private readonly invertedIndex = new Map<string, Set<number>>();
  private readonly docFreq = new Map<string, number>();
  private readonly avgDocLength: number;

  constructor(chunks: KnowledgeChunk[], options: BM25Options = {}) {
    this.k1 = options.k1 ?? 1.5;
    this.b = options.b ?? 0.75;
    const headingWeight = options.headingWeight ?? 2.5;
    const entityWeight = options.entityWeight ?? 2.0;
    const bodyWeight = options.bodyWeight ?? 1.0;

    let totalLength = 0;

    for (let docIdx = 0; docIdx < chunks.length; docIdx++) {
      const chunk = chunks[docIdx];
      const termFreqs = new Map<string, number>();
      let weightedLen = 0;

      const addTokens = (tokens: string[], weight: number) => {
        for (const tok of tokens) {
          termFreqs.set(tok, (termFreqs.get(tok) ?? 0) + weight);
          weightedLen += weight;
        }
      };

      addTokens(tokenizeTechnicalText(chunk.sectionHeading), headingWeight);
      addTokens(
        tokenizeTechnicalText(
          [...chunk.entities, ...chunk.technologies].join(" "),
        ),
        entityWeight,
      );
      addTokens(tokenizeTechnicalText(chunk.normalizedText), bodyWeight);

      this.docs.push({
        chunk,
        termFreqs,
        length: weightedLen,
      });
      totalLength += weightedLen;

      for (const term of termFreqs.keys()) {
        let postings = this.invertedIndex.get(term);
        if (!postings) {
          postings = new Set<number>();
          this.invertedIndex.set(term, postings);
        }
        postings.add(docIdx);
        this.docFreq.set(term, (this.docFreq.get(term) ?? 0) + 1);
      }
    }

    this.avgDocLength = chunks.length > 0 ? totalLength / chunks.length : 0;
  }

  search(
    query: string,
    topK = 10,
    allowedChunkIds?: Set<string>,
  ): RankedCandidate[] {
    const queryTokens = tokenizeTechnicalText(query);
    if (queryTokens.length === 0 || this.docs.length === 0 || topK <= 0) {
      return [];
    }

    const N = this.docs.length;
    const scores = new Map<number, number>();
    const uniqueQueryTerms = Array.from(new Set(queryTokens));

    for (const term of uniqueQueryTerms) {
      const postings = this.invertedIndex.get(term);
      if (!postings) continue;

      const df = this.docFreq.get(term) ?? 0;
      const idf = Math.log(1 + (N - df + 0.5) / (df + 0.5));

      for (const docIdx of postings) {
        const doc = this.docs[docIdx];
        if (allowedChunkIds && !allowedChunkIds.has(doc.chunk.id)) continue;

        const tf = doc.termFreqs.get(term) ?? 0;
        const norm =
          1 - this.b + this.b * (doc.length / Math.max(this.avgDocLength, 1));
        const termScore =
          idf * ((tf * (this.k1 + 1)) / (tf + this.k1 * norm));

        scores.set(docIdx, (scores.get(docIdx) ?? 0) + termScore);
      }
    }

    const ranked = Array.from(scores.entries())
      .map(([docIdx, score]) => ({
        chunkId: this.docs[docIdx].chunk.id,
        score,
      }))
      .filter((r) => r.score > 0)
      .sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        return a.chunkId.localeCompare(b.chunkId);
      })
      .slice(0, topK);

    return ranked.map((item, idx) => ({
      chunkId: item.chunkId,
      rank: idx + 1,
      score: item.score,
    }));
  }
}
