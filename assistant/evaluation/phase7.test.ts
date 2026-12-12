import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { POST as chatPost } from "../../src/app/api/assistant/chat/route.ts";
import { ConversationalOrchestrator } from "../conversation/orchestrator.ts";
import {
  DEFAULT_EMBEDDING_CONFIG,
  GEMINI_EMBEDDING_CONFIG,
} from "../embeddings/config.ts";
import { resolveEmbeddingArtifactPaths } from "../embeddings/factory.ts";
import { validateEmbeddingsManifest } from "../embeddings/manifest.ts";
import { assertValidVector } from "../embeddings/similarity.ts";
import { LocalFallbackGenerationProvider } from "../generation/providers/local-fallback.ts";
import { GenerationRouter } from "../generation/router.ts";
import { sha256 } from "../ingestion/normalize.ts";
import type { KnowledgeChunk } from "../ingestion/schema.ts";
import { HybridRetriever } from "../retrieval/retrieve.ts";
import {
  DistributedRateLimiter,
  isAssistantEnabled,
} from "../security/rate-limit.ts";

test("Phase 7 Kill Switch: ASSISTANT_ENABLED disables /api/assistant/chat with 503", async () => {
  const prev = process.env.ASSISTANT_ENABLED;
  try {
    delete process.env.ASSISTANT_ENABLED;
    assert.equal(isAssistantEnabled(), true);

    process.env.ASSISTANT_ENABLED = "false";
    assert.equal(isAssistantEnabled(), false);

    const req = new Request("http://localhost/api/assistant/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: "Hi", stream: false }),
    });
    const res = await chatPost(req);
    assert.equal(res.status, 503);
    assert.equal(res.headers.get("Retry-After"), "300");
    const body = (await res.json()) as { code?: string };
    assert.equal(body.code, "ASSISTANT_DISABLED");
  } finally {
    if (prev === undefined) delete process.env.ASSISTANT_ENABLED;
    else process.env.ASSISTANT_ENABLED = prev;
  }
});

test("Phase 7 Distributed Rate Limiting: atomic multi-exec, concurrency, global budget, and fail-closed on Redis error", async () => {
  const originalFetch = globalThis.fetch;
  try {
    const calledUrls: string[] = [];

    // 1. Allowed request via atomic /multi-exec + DECR on release
    globalThis.fetch = async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      calledUrls.push(url);
      if (url.endsWith("/multi-exec")) {
        return new Response(
          JSON.stringify([
            { result: 1 }, // global INCR
            { result: 1 },
            { result: 1 }, // active concurrency INCR
            { result: 1 },
            { result: 1 }, // burst INCR
            { result: 1 },
            { result: 1 }, // window INCR
            { result: 1 },
          ]),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ result: 0 }), { status: 200 });
    };

    const limiter = new DistributedRateLimiter({
      restUrl: "https://example.upstash.io",
      restToken: "test-token",
      maxRequestsPerWindow: 2,
      maxBurstRequests: 2,
      maxConcurrentPerClient: 2,
      globalRequestBudget: 5,
      failClosedOnError: true,
    });

    const ok = await limiter.acquireAsync("client-a", 1000);
    assert.equal(ok.allowed, true);
    assert.ok(calledUrls.some((u) => u.endsWith("/multi-exec")));
    if (ok.allowed) ok.release();
    // Wait a microtask for fire-and-forget DECR
    await new Promise((r) => setTimeout(r, 10));
    assert.ok(calledUrls.some((u) => u.includes("/decr/")));

    // 2. Distributed concurrency limit exceeded
    globalThis.fetch = async () =>
      new Response(
        JSON.stringify([
          { result: 2 }, // global
          { result: 1 },
          { result: 3 }, // active > maxConcurrentPerClient (2)
          { result: 1 },
          { result: 1 }, // burst
          { result: 1 },
          { result: 1 }, // window
          { result: 1 },
        ]),
        { status: 200 },
      );

    const blockedConc = await limiter.acquireAsync("client-conc", 1000);
    assert.equal(blockedConc.allowed, false);
    if (!blockedConc.allowed) {
      assert.equal(blockedConc.reason, "concurrency");
    }

    // 3. Global hourly quota exhausted across instances
    globalThis.fetch = async () =>
      new Response(
        JSON.stringify([
          { result: 6 }, // > globalRequestBudget (5)
          { result: 1 },
          { result: 1 }, // active
          { result: 1 },
          { result: 1 }, // burst
          { result: 1 },
          { result: 1 }, // window
          { result: 1 },
        ]),
        { status: 200 },
      );

    const blockedGlobal = await limiter.acquireAsync("client-b", 1000);
    assert.equal(blockedGlobal.allowed, false);
    if (!blockedGlobal.allowed) {
      assert.equal(blockedGlobal.reason, "global_budget");
    }

    // 4. Redis unreachable with failClosedOnError=true (production default) -> DENY
    globalThis.fetch = async () => {
      throw new Error("Redis timeout");
    };
    const deniedFailClosed = await limiter.acquireAsync("client-c", 2000);
    assert.equal(deniedFailClosed.allowed, false);
    if (!deniedFailClosed.allowed) {
      assert.equal(deniedFailClosed.reason, "global_budget");
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Phase 7 Embedding Integrity: local 384d and hosted Gemini 768d artifacts match chunks.json", () => {
  const indexDir = path.join(process.cwd(), "assistant", "index");
  const chunksRaw = fs.readFileSync(path.join(indexDir, "chunks.json"), "utf8");
  const chunks = JSON.parse(chunksRaw) as KnowledgeChunk[];
  const expectedHash = sha256(chunksRaw);

  for (const cfg of [DEFAULT_EMBEDDING_CONFIG, GEMINI_EMBEDDING_CONFIG]) {
    const { binPath, manifestPath } = resolveEmbeddingArtifactPaths(indexDir, cfg);
    assert.ok(fs.existsSync(binPath), `Missing binary artifact: ${binPath}`);
    assert.ok(
      fs.existsSync(manifestPath),
      `Missing manifest artifact: ${manifestPath}`,
    );

    const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
    validateEmbeddingsManifest(manifest, cfg.dimensions);
    assert.equal(manifest.chunkIndexHash, expectedHash);
    assert.equal(manifest.chunkCount, chunks.length);
    assert.equal(manifest.dimensions, cfg.dimensions);

    const buf = fs.readFileSync(binPath);
    assert.equal(buf.byteLength, manifest.vectorByteLength);
    assert.equal(buf.byteLength, chunks.length * cfg.dimensions * 4);

    const floats = new Float32Array(
      buf.buffer,
      buf.byteOffset,
      buf.byteLength / 4,
    );
    for (let i = 0; i < chunks.length; i++) {
      const vec = floats.subarray(i * cfg.dimensions, (i + 1) * cfg.dimensions);
      assertValidVector(vec, cfg.dimensions, `${cfg.modelId}[${i}]`);
    }
  }
});

test("Phase 7 Credential Safety: no exposed NEXT_PUBLIC API keys or hardcoded secrets in source", () => {
  const leakRe =
    /(NEXT_PUBLIC_(?:GROQ|GEMINI|GOOGLE|UPSTASH)|gsk_[A-Za-z0-9]{20,}|AIzaSy[A-Za-z0-9_-]{20,})/;
  const found: string[] = [];

  function walk(dir: string) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory() && !/node_modules|\.next|index/.test(entry.name)) {
        walk(full);
      } else if (
        entry.isFile() &&
        /\.(ts|tsx|js|mjs|md|mdx)$/.test(entry.name)
      ) {
        const content = fs.readFileSync(full, "utf8");
        if (leakRe.test(content)) found.push(full);
      }
    }
  }

  walk(path.join(process.cwd(), "src"));
  walk(path.join(process.cwd(), "assistant"));
  assert.deepEqual(found, []);
});

test("Phase 7 Personal Projects Completeness: explicit request retrieves all four featured projects including Anatomy", async () => {
  const retriever = new HybridRetriever();
  const orch = new ConversationalOrchestrator({
    retriever,
    router: new GenerationRouter({
      priority: ["local-fallback"],
      providers: { "local-fallback": new LocalFallbackGenerationProvider() },
    }),
  });

  const turn = await orch.answer({
    query: "List all personal projects Raviraj has built",
  });
  const retrieved = turn.debug?.retrieval?.results ?? [];
  assert.ok(retrieved.length > 0);

  const projectNames = new Set(
    retrieved.map((r) => r.metadata.projectOrRepo).filter(Boolean),
  );
  for (const expected of ["EchoID", "InkRush", "Terminal Chat", "Anatomy"]) {
    assert.ok(
      projectNames.has(expected),
      `Missing ${expected} from retrieved projects: ${Array.from(projectNames).join(", ")}`,
    );
  }
  for (const r of retrieved) {
    assert.equal(r.category, "project");
    assert.notEqual(r.parentDocumentId, "portfolio-engineering-decisions");
    assert.equal(r.parentDocumentId.startsWith("contribution-"), false);
  }
});
