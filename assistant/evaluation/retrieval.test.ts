import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import type { EmbeddingConfig, EmbeddingProvider } from "../embeddings/interface.ts";
import type { KnowledgeChunk } from "../ingestion/schema.ts";
import { BM25Index } from "../retrieval/bm25.ts";
import { HybridRetriever } from "../retrieval/retrieve.ts";
import { tokenizeTechnicalText } from "../retrieval/tokenizer.ts";

const chunks = JSON.parse(
  fs.readFileSync(
    path.join(process.cwd(), "assistant", "index", "chunks.json"),
    "utf8",
  ),
) as KnowledgeChunk[];

test("Unit: technical tokenizer preserves C, C++, C#, PR numbers, and versions", () => {
  const tokens = tokenizeTechnicalText(
    "Uses C, C++, C#, Go 1.26+, Next.js 16.5.1, answerLoops PR #745, and AUTH_GITHUB_ID.",
  );
  assert.ok(tokens.includes("c"));
  assert.ok(tokens.includes("c++"));
  assert.ok(tokens.includes("c#"));
  assert.ok(tokens.includes("go"));
  assert.ok(tokens.includes("1.26+"));
  assert.ok(tokens.includes("next.js"));
  assert.ok(tokens.includes("#745"));
  assert.ok(tokens.includes("auth_github_id"));
  assert.ok(tokens.includes("answerloops"));
});

test("Unit: BM25 retrieves exact PR numbers and technical identifiers accurately", () => {
  const bm25 = new BM25Index(chunks);

  const pr745 = bm25.search("PR #745 GitHub sign-in", 3);
  assert.equal(
    pr745[0].chunkId,
    "contribution-answerloops::pr-745-github-authentication::0",
  );

  const pr605 = bm25.search("Oxynote #605 realtime session", 3);
  assert.equal(
    pr605[0].chunkId,
    "contribution-oxynote::pr-605-real-time-session-revalidation::0",
  );

  const stft = bm25.search("STFT Hann window spectrogram", 3);
  assert.equal(stft[0].chunkId, "project-echoid-readme::fingerprinting-pipeline::0");
});

test("Unit: empty queries and no-match queries return insufficientEvidence", async () => {
  const retriever = new HybridRetriever();
  const empty = await retriever.retrieve("   ", { mode: "lexical" });
  assert.equal(empty.results.length, 0);
  assert.equal(empty.insufficientEvidence, true);

  const noMatch = await retriever.retrieve("xyzzy_nonexistent_quantum_flux_999", {
    mode: "lexical",
  });
  assert.equal(noMatch.results.length, 0);
  assert.equal(noMatch.insufficientEvidence, true);
});

test("Unit: provider failure degrades gracefully to BM25 with explicit degraded indicator", async () => {
  const failingProvider: EmbeddingProvider = {
    config: {
      providerName: "transformers-js",
      modelId: "Xenova/paraphrase-multilingual-MiniLM-L12-v2",
      revision: "main",
      dimensions: 384,
      pooling: "mean",
      normalize: true,
      dtype: "q8",
      queryPrefix: "",
      documentPrefix: "",
    } satisfies EmbeddingConfig,
    async init() {
      throw new Error("Simulated ONNX runtime unavailable");
    },
    async embedDocument() {
      throw new Error("Simulated failure");
    },
    async embedDocuments() {
      throw new Error("Simulated failure");
    },
    async embedQuery() {
      throw new Error("Simulated failure");
    },
  };

  const retriever = new HybridRetriever({ provider: failingProvider });
  const res = await retriever.retrieve("Has Raviraj built concurrent systems?", {
    mode: "hybrid",
    topK: 3,
  });

  assert.equal(res.requestedMode, "hybrid");
  assert.equal(res.actualMode, "lexical");
  assert.equal(res.degraded, true);
  assert.match(res.degradedReason ?? "", /Simulated ONNX runtime unavailable/);
  assert.ok(res.results.length > 0);
  assert.equal(res.results[0].semanticScore, undefined);
  assert.ok((res.results[0].lexicalScore ?? 0) > 0);
});

test("Integration (real model): hybrid retrieval handles natural-language, paraphrased, and cross-project queries", async () => {
  const retriever = new HybridRetriever();

  // Paraphrased / natural language
  const nl = await retriever.retrieve(
    "Has he fixed any authentication or security-related issues?",
    { mode: "hybrid", topK: 5 },
  );
  assert.equal(nl.actualMode, "hybrid");
  assert.equal(nl.degraded, false);
  assert.equal(nl.insufficientEvidence, false);
  const nlDocs = new Set(nl.results.map((r) => r.parentDocumentId));
  assert.ok(
    nlDocs.has("contribution-answerloops") ||
      nlDocs.has("contribution-oxynote") ||
      nlDocs.has("project-shat-readme"),
  );

  // Cross-project retrieval & source attribution
  const cross = await retriever.retrieve(
    "How does he manage multiple users simultaneously?",
    { mode: "hybrid", topK: 5 },
  );
  assert.ok(cross.results.length >= 2);
  for (const r of cross.results) {
    assert.ok(r.sourceReference.startsWith("https://"));
  }
});
