import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import {
  DEFAULT_EMBEDDING_CONFIG,
  GEMINI_EMBEDDING_CONFIG,
} from "../embeddings/config.ts";
import {
  createEmbeddingProvider,
  resolveEmbeddingArtifactPaths,
} from "../embeddings/factory.ts";
import { GeminiEmbeddingProvider } from "../embeddings/hosted-gemini.ts";
import { HybridRetriever } from "../retrieval/retrieve.ts";

test("Phase 3.5: model-isolated artifact paths separate local 384d and hosted 768d spaces", () => {
  const indexDir = path.join(process.cwd(), "assistant", "index");
  const localPaths = resolveEmbeddingArtifactPaths(
    indexDir,
    DEFAULT_EMBEDDING_CONFIG,
  );
  const geminiPaths = resolveEmbeddingArtifactPaths(
    indexDir,
    GEMINI_EMBEDDING_CONFIG,
  );

  assert.notEqual(localPaths.binPath, geminiPaths.binPath);
  assert.notEqual(localPaths.manifestPath, geminiPaths.manifestPath);
  assert.match(geminiPaths.binPath, /gemini-embedding-001\.bin$/);
});

test("Phase 3.5: GeminiEmbeddingProvider validates missing credentials and normalizes mock response", async () => {
  const noKey = new GeminiEmbeddingProvider({ apiKey: "" });
  await assert.rejects(() => noKey.init(), /GEMINI_API_KEY is not set/);

  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () =>
    new Response(
      JSON.stringify({
        embedding: {
          values: Array.from({ length: 768 }, (_, i) => (i === 0 ? 3 : i === 1 ? 4 : 0)),
        },
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    )) as typeof fetch;

  try {
    const provider = new GeminiEmbeddingProvider({ apiKey: "test-key" });
    const vec = await provider.embedQuery("test query");
    assert.equal(vec.length, 768);
    assert.ok(Math.abs(vec[0] - 0.6) < 1e-5);
    assert.ok(Math.abs(vec[1] - 0.8) < 1e-5);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Phase 3.5: factory selects hosted Gemini provider without importing ONNX", async () => {
  const provider = await createEmbeddingProvider("gemini");
  assert.equal(provider.config.providerName, "google-gemini");
  assert.equal(provider.config.dimensions, 768);
});

test("Phase 3.5: adaptive context selection routes direct_lookup, hybrid, and full_context", async () => {
  const retriever = new HybridRetriever();

  const direct = await retriever.retrieve("What did Raviraj build in PR #745?", {
    mode: "hybrid",
    strategy: "auto",
  });
  assert.equal(direct.strategyUsed, "direct_lookup");
  assert.ok(
    direct.results.some(
      (r) =>
        r.chunkId ===
        "contribution-answerloops::pr-745-github-authentication::0",
    ),
  );
  assert.equal(direct.topicRelevance, "high");

  const broad = await retriever.retrieve(
    "What has he actually shipped outside college projects?",
    { mode: "hybrid", strategy: "auto" },
  );
  assert.equal(broad.strategyUsed, "full_context");
  assert.equal(broad.insufficientEvidence, false);
  assert.ok(broad.totalContextTokens <= 3200);
  assert.ok(
    broad.results.some((r) => r.parentDocumentId === "contribution-answerloops"),
  );
});

test("Phase 3.5: distinguishes topic relevance from answer sufficiency on false-premise claim", async () => {
  const retriever = new HybridRetriever();
  const res = await retriever.retrieve(
    "Describe EchoID's paid SaaS pricing tiers and Stripe billing integration.",
    { mode: "hybrid", strategy: "hybrid" },
  );
  assert.notEqual(res.topicRelevance, "none");
  assert.notEqual(res.answerSufficiency, "sufficient");
});
