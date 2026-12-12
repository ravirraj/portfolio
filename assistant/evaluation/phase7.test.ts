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
import { sha256Canonical } from "../ingestion/normalize.ts";
import type { KnowledgeChunk } from "../ingestion/schema.ts";
import { HybridRetriever } from "../retrieval/retrieve.ts";
import {
  ADMIT_LUA_SCRIPT,
  createAssistantRateLimiter,
  DistributedRateLimiter,
  FailClosedRateLimiter,
  isAssistantEnabled,
  PROVIDER_BUDGET_LUA_SCRIPT,
} from "../security/rate-limit.ts";

/**
 * Faithful stateful fake Redis implementing the exact semantics of
 * `ADMIT_LUA_SCRIPT`, `PROVIDER_BUDGET_LUA_SCRIPT`, and `ZREM`.
 * Used strictly for deterministic unit tests (NOT a substitute for live Redis).
 */
function createStatefulRedisFake() {
  const counters = new Map<string, { value: number; expiresAtMs: number }>();
  const leases = new Map<string, Map<string, number>>();
  const commands: string[][] = [];

  function getCounter(key: string, nowMs: number): number {
    const entry = counters.get(key);
    if (!entry) return 0;
    if (nowMs >= entry.expiresAtMs) {
      counters.delete(key);
      return 0;
    }
    return entry.value;
  }

  function incrCounter(key: string, ttlSec: number, nowMs: number): number {
    const cur = getCounter(key, nowMs);
    const next = cur + 1;
    const prevExpiry = counters.get(key)?.expiresAtMs;
    counters.set(key, {
      value: next,
      expiresAtMs: cur === 0 ? nowMs + ttlSec * 1000 : (prevExpiry ?? nowMs + ttlSec * 1000),
    });
    return next;
  }

  function handle(cmd: string[]): unknown {
    commands.push(cmd);
    const op = cmd[0];
    if (op === "ZREM") {
      const [, key, member] = cmd;
      const set = leases.get(key);
      if (!set) return 0;
      const existed = set.delete(member);
      return existed ? 1 : 0;
    }

    if (op === "EVAL" && cmd[1] === ADMIT_LUA_SCRIPT) {
      const [, , , globalKey, burstKey, windowKey, leaseZsetKey] = cmd;
      const nowMs = Number(cmd[7]);
      const globalBudget = Number(cmd[8]);
      const globalTtl = Number(cmd[9]);
      const burstLimit = Number(cmd[10]);
      const burstTtl = Number(cmd[11]);
      const windowLimit = Number(cmd[12]);
      const windowTtl = Number(cmd[13]);
      const maxConcurrent = Number(cmd[14]);
      const leaseTtlMs = Number(cmd[15]);
      const leaseId = cmd[16];

      let set = leases.get(leaseZsetKey);
      if (!set) {
        set = new Map();
        leases.set(leaseZsetKey, set);
      }
      for (const [id, exp] of set.entries()) {
        if (exp <= nowMs) set.delete(id);
      }

      if (set.size >= maxConcurrent) return ["deny", "concurrency", 2];
      if (getCounter(burstKey, nowMs) >= burstLimit) {
        return ["deny", "burst", Math.max(1, burstTtl)];
      }
      if (getCounter(windowKey, nowMs) >= windowLimit) {
        return ["deny", "rate_limit", Math.max(1, windowTtl)];
      }
      if (getCounter(globalKey, nowMs) >= globalBudget) {
        return ["deny", "global_budget", Math.min(300, Math.max(1, globalTtl))];
      }

      incrCounter(globalKey, globalTtl, nowMs);
      incrCounter(burstKey, burstTtl, nowMs);
      incrCounter(windowKey, windowTtl, nowMs);
      set.set(leaseId, nowMs + leaseTtlMs);
      return ["allow", leaseId];
    }

    if (op === "EVAL" && cmd[1] === PROVIDER_BUDGET_LUA_SCRIPT) {
      const [, , , hourlyKey, dailyKey, monthlyKey] = cmd;
      const hLimit = Number(cmd[6]);
      const hTtl = Number(cmd[7]);
      const dLimit = Number(cmd[8]);
      const dTtl = Number(cmd[9]);
      const mLimit = Number(cmd[10]);
      const mTtl = Number(cmd[11]);
      const nowMs = Date.now();
      if (getCounter(hourlyKey, nowMs) >= hLimit) return 0;
      if (dailyKey && dLimit > 0 && getCounter(dailyKey, nowMs) >= dLimit) return 0;
      if (monthlyKey && mLimit > 0 && getCounter(monthlyKey, nowMs) >= mLimit) return 0;
      incrCounter(hourlyKey, hTtl, nowMs);
      if (dailyKey && dLimit > 0) incrCounter(dailyKey, dTtl, nowMs);
      if (monthlyKey && mLimit > 0) incrCounter(monthlyKey, mTtl, nowMs);
      return 1;
    }

    throw new Error(`Unexpected fake Redis command: ${op}`);
  }

  return { handle, counters, leases, commands };
}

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

test("Phase 7 Distributed Rate Limiting: check-before-increment prevents rejected spam from burning global budget", async () => {
  const originalFetch = globalThis.fetch;
  const fake = createStatefulRedisFake();
  try {
    globalThis.fetch = async (_input, init) => {
      const cmd = JSON.parse(String(init?.body ?? "[]")) as string[];
      return new Response(JSON.stringify({ result: fake.handle(cmd) }), {
        status: 200,
      });
    };

    const limiter = new DistributedRateLimiter({
      restUrl: "https://example.upstash.io",
      restToken: "test-token",
      burstWindowMs: 10_000,
      maxBurstRequests: 2,
      windowMs: 60_000,
      maxRequestsPerWindow: 4,
      maxConcurrentPerClient: 1,
      globalWindowMs: 3_600_000,
      globalRequestBudget: 4,
      concurrencyLeaseMs: 15_000,
      maxProviderCallsPerWindow: 2,
      failClosedOnError: true,
    });

    // 1. First request from abusive client is allowed and holds unique lease
    const r1 = await limiter.acquireAsync("spammer", 1000);
    assert.equal(r1.allowed, true);

    // 2. Concurrent request from same client is denied (and must NOT burn global budget)
    const rConc = await limiter.acquireAsync("spammer", 1001);
    assert.equal(rConc.allowed, false);
    if (!rConc.allowed) assert.equal(rConc.reason, "concurrency");

    // 3. Release twice (idempotent) — only one ZREM should be emitted
    if (r1.allowed) {
      await r1.release();
      await r1.release();
    }
    const zremCount = fake.commands.filter((c) => c[0] === "ZREM").length;
    assert.equal(zremCount, 1);

    // 4. Second request allowed; spammer now hits burst (2/10s)
    const r2 = await limiter.acquireAsync("spammer", 2000);
    assert.equal(r2.allowed, true);
    if (r2.allowed) await r2.release();

    // 5. Ten rejected burst requests MUST NOT exhaust global budget (3)
    for (let i = 0; i < 10; i++) {
      const denied = await limiter.acquireAsync("spammer", 2500 + i);
      assert.equal(denied.allowed, false);
      if (!denied.allowed) assert.equal(denied.reason, "burst");
    }

    // 6. Legitimate second visitor STILL gets admitted because global count is 2 < 3!
    const legit = await limiter.acquireAsync("legit-user", 3000);
    assert.equal(legit.allowed, true);

    // 7. Expired lease (15s later) does not block newer request, and delayed release
    //    of the old lease does NOT delete the newer request's active lease.
    const newer = await limiter.acquireAsync("legit-user", 20_000);
    assert.equal(newer.allowed, true);
    if (legit.allowed) await legit.release(); // delayed release of old leaseId
    assert.equal(fake.leases.get("assistant:rl:l:legit-user")?.size, 1);
    if (newer.allowed) await newer.release();
    assert.equal(fake.leases.get("assistant:rl:l:legit-user")?.size, 0);

    // 8. Global provider-call budget enforced atomically
    assert.equal(await limiter.consumeProviderCallAsync("generation"), true);
    assert.equal(await limiter.consumeProviderCallAsync("retry"), true);
    assert.equal(await limiter.consumeProviderCallAsync("failover"), false);

    // 9. Redis failure with failClosedOnError=true denies admission & provider budget
    globalThis.fetch = async () => {
      throw new Error("Redis timeout");
    };
    const deniedErr = await limiter.acquireAsync("any-user", 30_000);
    assert.equal(deniedErr.allowed, false);
    assert.equal(await limiter.consumeProviderCallAsync("generation"), false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Phase 7 Production Fail-Closed: missing Redis config fails closed when NODE_ENV=production", async () => {
  const prevEnv = {
    NODE_ENV: process.env.NODE_ENV,
    UPSTASH_REDIS_REST_URL: process.env.UPSTASH_REDIS_REST_URL,
    UPSTASH_REDIS_REST_TOKEN: process.env.UPSTASH_REDIS_REST_TOKEN,
    ALLOW_IN_MEMORY_RATE_LIMIT: process.env.ALLOW_IN_MEMORY_RATE_LIMIT,
  };
  try {
    (process.env as Record<string, string | undefined>).NODE_ENV = "production";
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
    delete process.env.ALLOW_IN_MEMORY_RATE_LIMIT;

    const limiter = createAssistantRateLimiter();
    assert.ok(limiter instanceof FailClosedRateLimiter);
    assert.equal(limiter.mode, "fail-closed");

    const decision = await limiter.acquireAsync("visitor");
    assert.equal(decision.allowed, false);
    assert.equal(await limiter.consumeProviderCallAsync("embedding"), false);
  } finally {
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete (process.env as Record<string, string | undefined>)[k];
      else (process.env as Record<string, string | undefined>)[k] = v;
    }
  }
});

test("Phase 7 Embedding Integrity: local 384d and hosted Gemini 768d artifacts match chunks.json", () => {
  const indexDir = path.join(process.cwd(), "assistant", "index");
  const chunksRaw = fs.readFileSync(path.join(indexDir, "chunks.json"), "utf8");
  const chunks = JSON.parse(chunksRaw) as KnowledgeChunk[];
  const expectedHash = sha256Canonical(chunksRaw);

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
