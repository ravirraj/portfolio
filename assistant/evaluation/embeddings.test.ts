import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { validateEmbeddingsManifest } from "../embeddings/build-embeddings.ts";
import { DEFAULT_EMBEDDING_CONFIG } from "../embeddings/config.ts";
import { TransformersEmbeddingProvider } from "../embeddings/provider.ts";
import {
  assertValidVector,
  cosineSimilarity,
  l2Normalize,
} from "../embeddings/similarity.ts";
import type { KnowledgeChunk } from "../ingestion/schema.ts";
import { SemanticIndex } from "../retrieval/semantic.ts";

test("Unit: cosine similarity is exact for deterministic vectors", () => {
  const a = new Float32Array([1, 0, 0]);
  const b = new Float32Array([1, 0, 0]);
  const c = new Float32Array([0, 1, 0]);
  const d = new Float32Array([-1, 0, 0]);

  assert.ok(Math.abs(cosineSimilarity(a, b) - 1) < 1e-6);
  assert.ok(Math.abs(cosineSimilarity(a, c) - 0) < 1e-6);
  assert.ok(Math.abs(cosineSimilarity(a, d) - -1) < 1e-6);

  const norm = l2Normalize([3, 4]);
  assert.ok(Math.abs(norm[0] - 0.6) < 1e-6);
  assert.ok(Math.abs(norm[1] - 0.8) < 1e-6);
});

test("Unit: dimension mismatch and invalid vectors (NaN, Infinity, zero-norm) are rejected", () => {
  assert.throws(
    () => cosineSimilarity([1, 0], [1, 0, 0]),
    /Dimension mismatch/,
  );
  assert.throws(
    () => assertValidVector([Number.NaN, 1], 2),
    /non-finite/,
  );
  assert.throws(
    () => assertValidVector([Number.POSITIVE_INFINITY, 1], 2),
    /non-finite/,
  );
  assert.throws(
    () => assertValidVector([0, 0, 0], 3),
    /zero-magnitude/,
  );
});

test("Unit: embedding manifest validation and stale index detection", () => {
  const chunks = JSON.parse(
    fs.readFileSync(
      path.join(process.cwd(), "assistant", "index", "chunks.json"),
      "utf8",
    ),
  ) as KnowledgeChunk[];
  const embManifest = JSON.parse(
    fs.readFileSync(
      path.join(process.cwd(), "assistant", "index", "embeddings-manifest.json"),
      "utf8",
    ),
  );

  assert.doesNotThrow(() =>
    validateEmbeddingsManifest(
      embManifest,
      DEFAULT_EMBEDDING_CONFIG.dimensions,
    ),
  );

  assert.throws(
    () =>
      validateEmbeddingsManifest({ ...embManifest, vectorByteLength: 123 }, 384),
    /vectorByteLength mismatch/,
  );

  const staleChunks = chunks.map((c, idx) =>
    idx === 0 ? { ...c, contentHash: "0000000000000000stale" } : c,
  );
  const bin = fs.readFileSync(
    path.join(process.cwd(), "assistant", "index", "embeddings.bin"),
  );
  const floats = new Float32Array(
    bin.buffer,
    bin.byteOffset,
    bin.byteLength / 4,
  );

  assert.throws(
    () =>
      new SemanticIndex(
        staleChunks,
        embManifest,
        floats,
        new TransformersEmbeddingProvider(),
      ),
    /Stale embeddings index/,
  );
});

test("Integration (real model): TransformersEmbeddingProvider produces 384d normalized vectors", async () => {
  const provider = new TransformersEmbeddingProvider();
  const qVec = await provider.embedQuery("audio fingerprinting engine in Go");
  assertValidVector(qVec, 384, "real-query");

  let normSq = 0;
  for (let i = 0; i < qVec.length; i++) normSq += qVec[i] * qVec[i];
  assert.ok(Math.abs(Math.sqrt(normSq) - 1) < 1e-3);
});
