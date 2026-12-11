import assert from "node:assert/strict";
import test from "node:test";
import type { KnowledgeChunk } from "../ingestion/schema.ts";
import { selectContext } from "../retrieval/context.ts";
import { reciprocalRankFusion } from "../retrieval/fusion.ts";
import type { RankedCandidate, RetrievedChunkResult } from "../retrieval/types.ts";

test("Unit: RRF computes exact 1-based reciprocal rank fusion scores", () => {
  const lex: RankedCandidate[] = [
    { chunkId: "a", rank: 1, score: 10 },
    { chunkId: "b", rank: 2, score: 8 },
  ];
  const sem: RankedCandidate[] = [
    { chunkId: "b", rank: 1, score: 0.9 },
    { chunkId: "c", rank: 2, score: 0.8 },
  ];

  const fused = reciprocalRankFusion(lex, sem, { k: 60 });
  assert.equal(fused[0].chunkId, "b");
  assert.ok(
    Math.abs(fused[0].fusionScore - (1 / 62 + 1 / 61)) < 1e-9,
  );
  assert.equal(fused[0].lexicalRank, 2);
  assert.equal(fused[0].semanticRank, 1);

  assert.equal(fused[1].chunkId, "a");
  assert.equal(fused[1].semanticRank, undefined);
  assert.equal(fused[2].chunkId, "c");
  assert.equal(fused[2].lexicalRank, undefined);
});

test("Unit: RRF handles empty results and deterministic tie-breaking", () => {
  assert.deepEqual(reciprocalRankFusion([], []), []);

  const lex: RankedCandidate[] = [{ chunkId: "zeta", rank: 1, score: 5 }];
  const sem: RankedCandidate[] = [{ chunkId: "alpha", rank: 1, score: 0.9 }];
  const fused = reciprocalRankFusion(lex, sem, { k: 60 });

  assert.equal(fused.length, 2);
  assert.equal(fused[0].fusionScore, fused[1].fusionScore);
  assert.equal(fused[0].chunkId, "alpha");
  assert.equal(fused[1].chunkId, "zeta");
});

test("Unit: context selection deduplicates near-identical text and enforces token budget", () => {
  const makeChunk = (
    id: string,
    parentDocumentId: string,
    text: string,
    approxTokens: number,
  ): KnowledgeChunk => ({
    id,
    parentDocumentId,
    sectionHeading: "Section",
    content: text,
    normalizedText: text,
    sourceReference: `https://example.com/${id}`,
    category: "project",
    entities: [],
    technologies: ["Go"],
    metadata: {
      sourceType: "curated-markdown",
      sourcePath: "assistant/knowledge/projects/anatomy.md",
      verificationStatus: "verified",
      headingPath: ["Section"],
      chunkIndex: 0,
      isUntrustedEvidence: true,
    },
    contentHash: id,
    approxTokens,
  });

  const c1 = makeChunk("c1", "doc1", "Go TCP chat server with RSA-2048 encryption", 100);
  const c2 = makeChunk("c2", "doc2", "Go TCP chat server with RSA-2048 encryption", 100);
  const c3 = makeChunk("c3", "doc3", "Audio fingerprinting engine using STFT and FFmpeg", 100);
  const c4 = makeChunk("c4", "doc4", "Multiplayer drawing canvas with WebSockets", 200);

  const map = new Map<string, KnowledgeChunk>([
    ["c1", c1],
    ["c2", c2],
    ["c3", c3],
    ["c4", c4],
  ]);

  const candidates: RetrievedChunkResult[] = [c1, c2, c3, c4].map((c, i) => ({
    chunkId: c.id,
    parentDocumentId: c.parentDocumentId,
    sectionHeading: c.sectionHeading,
    content: c.content,
    sourceReference: c.sourceReference,
    category: c.category,
    technologies: c.technologies,
    metadata: c.metadata,
    approxTokens: c.approxTokens,
    mode: "hybrid",
    finalRank: i + 1,
    lexicalScore: 5 - i,
    semanticScore: 0.45,
  }));

  const selected = selectContext(candidates, map, { maxContextTokens: 220 });
  assert.equal(selected.insufficientEvidence, false);
  // c2 is deduplicated against c1; c4 exceeds 220 token budget (100+100+200 > 220)
  assert.deepEqual(
    selected.selected.map((s) => s.chunkId),
    ["c1", "c3"],
  );
  assert.equal(selected.totalContextTokens, 200);
});
