import assert from "node:assert/strict";
import test from "node:test";
import { POST as chatPost } from "../../src/app/api/assistant/chat/route.ts";
import {
  ADMIT_LUA_SCRIPT,
  ADMIT_SSH_LUA_SCRIPT,
  DistributedRateLimiter,
  FailClosedRateLimiter,
  InMemoryRateLimiter,
} from "../security/rate-limit.ts";
import {
  authenticateAssistantRequest,
  hashSshSessionId,
  verifySshBearerToken,
} from "../security/ssh-auth.ts";

function createSshRedisFake() {
  const counters = new Map<string, { value: number; expiresAtMs: number }>();
  const leases = new Map<string, Map<string, number>>();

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
      expiresAtMs:
        cur === 0
          ? nowMs + ttlSec * 1000
          : (prevExpiry ?? nowMs + ttlSec * 1000),
    });
    return next;
  }

  function pruneLeases(key: string, nowMs: number): Map<string, number> {
    let set = leases.get(key);
    if (!set) {
      set = new Map();
      leases.set(key, set);
    }
    for (const [id, exp] of set.entries()) {
      if (exp <= nowMs) set.delete(id);
    }
    return set;
  }

  return {
    leases,
    counters,
    handle(cmd: string[]): unknown {
      const op = cmd[0];
      if (op === "ZREM") {
        const set = leases.get(cmd[1]!);
        return set && set.delete(cmd[2]!) ? 1 : 0;
      }
      if (op === "EVAL" && cmd[1] === ADMIT_LUA_SCRIPT) {
        const [, , , gKey, bKey, wKey, lKey] = cmd;
        const nowMs = Number(cmd[7]);
        const gBudget = Number(cmd[8]);
        const gTtl = Number(cmd[9]);
        const bLim = Number(cmd[10]);
        const bTtl = Number(cmd[11]);
        const wLim = Number(cmd[12]);
        const wTtl = Number(cmd[13]);
        const maxC = Number(cmd[14]);
        const leaseTtl = Number(cmd[15]);
        const leaseId = cmd[16]!;
        const lSet = pruneLeases(lKey!, nowMs);
        if (lSet.size >= maxC) return ["deny", "concurrency", 2];
        if (getCounter(bKey!, nowMs) >= bLim) return ["deny", "burst", bTtl];
        if (getCounter(wKey!, nowMs) >= wLim) return ["deny", "rate_limit", wTtl];
        if (getCounter(gKey!, nowMs) >= gBudget) {
          return ["deny", "global_budget", Math.min(300, gTtl)];
        }
        incrCounter(gKey!, gTtl, nowMs);
        incrCounter(bKey!, bTtl, nowMs);
        incrCounter(wKey!, wTtl, nowMs);
        lSet.set(leaseId, nowMs + leaseTtl);
        return ["allow", leaseId];
      }
      if (op === "EVAL" && cmd[1] === ADMIT_SSH_LUA_SCRIPT) {
        const [, , , gKey, sbKey, swKey, slKey, awKey, alKey] = cmd;
        const nowMs = Number(cmd[9]);
        const gBudget = Number(cmd[10]);
        const gTtl = Number(cmd[11]);
        const sbLim = Number(cmd[12]);
        const sbTtl = Number(cmd[13]);
        const swLim = Number(cmd[14]);
        const swTtl = Number(cmd[15]);
        const sMaxC = Number(cmd[16]);
        const awLim = Number(cmd[17]);
        const awTtl = Number(cmd[18]);
        const aMaxC = Number(cmd[19]);
        const leaseTtl = Number(cmd[20]);
        const leaseId = cmd[21]!;

        const slSet = pruneLeases(slKey!, nowMs);
        const alSet = pruneLeases(alKey!, nowMs);
        if (slSet.size >= sMaxC) return ["deny", "concurrency", 2];
        if (alSet.size >= aMaxC) return ["deny", "concurrency", 2];
        if (getCounter(sbKey!, nowMs) >= sbLim) return ["deny", "burst", sbTtl];
        if (getCounter(swKey!, nowMs) >= swLim) return ["deny", "rate_limit", swTtl];
        if (getCounter(awKey!, nowMs) >= awLim) return ["deny", "rate_limit", awTtl];
        if (getCounter(gKey!, nowMs) >= gBudget) {
          return ["deny", "global_budget", Math.min(300, gTtl)];
        }
        incrCounter(gKey!, gTtl, nowMs);
        incrCounter(sbKey!, sbTtl, nowMs);
        incrCounter(swKey!, swTtl, nowMs);
        incrCounter(awKey!, awTtl, nowMs);
        slSet.set(leaseId, nowMs + leaseTtl);
        alSet.set(leaseId, nowMs + leaseTtl);
        return ["allow", leaseId];
      }
      throw new Error(`Unexpected fake Redis command: ${op}`);
    },
  };
}

test("Phase 5B Auth: constant-time verification, rotation, and malformed session rejection", () => {
  const prevKeys = process.env.ASSISTANT_SSH_API_KEYS;
  try {
    process.env.ASSISTANT_SSH_API_KEYS = "secret-new-key-0001, secret-old-key-0002";

    assert.equal(
      verifySshBearerToken("secret-new-key-0001", ["secret-new-key-0001", "secret-old-key-0002"]),
      true,
    );
    assert.equal(
      verifySshBearerToken("secret-old-key-0002", ["secret-new-key-0001", "secret-old-key-0002"]),
      true,
    );
    assert.equal(
      verifySshBearerToken("wrong-secret-0000", ["secret-new-key-0001"]),
      false,
    );

    const secret = "hmac-test-secret";
    const validReq = new Request("http://localhost/api/assistant/chat", {
      headers: {
        Authorization: "Bearer secret-old-key-0002",
        "X-Assistant-Client": "ssh",
        "X-SSH-Session-ID": "sess_9f8e7d6c5b4a3210",
      },
    });
    const authOk = authenticateAssistantRequest(validReq, secret);
    assert.equal(authOk.mode, "ssh");
    if (authOk.mode === "ssh") {
      assert.equal(authOk.sshSessionKey.length, 16);
      assert.ok(!authOk.sshSessionKey.includes("9f8e7d6c"));
    }

    // Spoofed X-SSH-Session-ID without auth stays public (never trusted as SSH)
    const spoofed = new Request("http://localhost/api/assistant/chat", {
      headers: { "X-SSH-Session-ID": "sess_9f8e7d6c5b4a3210" },
    });
    assert.equal(authenticateAssistantRequest(spoofed, secret).mode, "public");

    // Invalid credentials on internal request NEVER fall back to public
    const badAuth = new Request("http://localhost/api/assistant/chat", {
      headers: {
        Authorization: "Bearer invalid-token",
        "X-Assistant-Client": "ssh",
        "X-SSH-Session-ID": "sess_9f8e7d6c5b4a3210",
      },
    });
    const resBad = authenticateAssistantRequest(badAuth, secret);
    assert.equal(resBad.mode, "error");
    if (resBad.mode === "error") {
      assert.equal(resBad.status, 401);
      assert.ok(!resBad.message.includes("invalid-token"));
    }

    // Malformed / username-like session IDs rejected with 400
    for (const badId of ["", "alice", "short123", "bad session id!"]) {
      assert.equal(hashSshSessionId(badId, secret), null);
    }
  } finally {
    if (prevKeys === undefined) delete process.env.ASSISTANT_SSH_API_KEYS;
    else process.env.ASSISTANT_SSH_API_KEYS = prevKeys;
  }
});

test("Phase 5B Route Auth & Kill Switch: SSH auth errors, rotation, and SSH_ASSISTANT_ENABLED", async () => {
  const prevKeys = process.env.ASSISTANT_SSH_API_KEYS;
  const prevSshEnabled = process.env.SSH_ASSISTANT_ENABLED;
  try {
    process.env.ASSISTANT_SSH_API_KEYS = "ssh-key-alpha-123456,ssh-key-beta-654321";

    // Missing Bearer token with X-Assistant-Client: ssh -> 401
    const noTokenRes = await chatPost(
      new Request("http://localhost/api/assistant/chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Assistant-Client": "ssh",
          "X-SSH-Session-ID": "sess_abcdef0123456789",
        },
        body: JSON.stringify({ message: "hi" }),
      }),
    );
    assert.equal(noTokenRes.status, 401);

    // Valid rotated token -> 200
    const okRes = await chatPost(
      new Request("http://localhost/api/assistant/chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer ssh-key-beta-654321",
          "X-Assistant-Client": "ssh",
          "X-SSH-Session-ID": "sess_abcdef0123456789",
        },
        body: JSON.stringify({
          message: "What did Raviraj build in PR #745?",
          stream: false,
        }),
      }),
    );
    assert.equal(okRes.status, 200);

    // Disable SSH integration via kill switch -> SSH gets 503 while public still gets 200
    process.env.SSH_ASSISTANT_ENABLED = "false";
    const sshDisabledRes = await chatPost(
      new Request("http://localhost/api/assistant/chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer ssh-key-alpha-123456",
          "X-Assistant-Client": "ssh",
          "X-SSH-Session-ID": "sess_abcdef0123456789",
        },
        body: JSON.stringify({ message: "What is EchoID?", stream: false }),
      }),
    );
    assert.equal(sshDisabledRes.status, 503);

    const publicStillOk = await chatPost(
      new Request("http://localhost/api/assistant/chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-real-ip": "10.10.10.5",
        },
        body: JSON.stringify({
          message: "What did Raviraj build in PR #745?",
          stream: false,
        }),
      }),
    );
    assert.equal(publicStillOk.status, 200);
  } finally {
    if (prevKeys === undefined) delete process.env.ASSISTANT_SSH_API_KEYS;
    else process.env.ASSISTANT_SSH_API_KEYS = prevKeys;
    if (prevSshEnabled === undefined) delete process.env.SSH_ASSISTANT_ENABLED;
    else process.env.SSH_ASSISTANT_ENABLED = prevSshEnabled;
  }
});

test("Phase 5B Rate Limits: atomic per-session, aggregate SSH, shared global budget, and fail-closed", async () => {
  const fake = createSshRedisFake();
  const prevFetch = globalThis.fetch;
  globalThis.fetch = (async (_url, init) => {
    const cmd = JSON.parse(String(init?.body ?? "[]")) as string[];
    return new Response(JSON.stringify({ result: fake.handle(cmd) }), {
      status: 200,
    });
  }) as typeof fetch;

  try {
    const limiter = new DistributedRateLimiter({
      restUrl: "https://fake-redis.example.com",
      restToken: "token",
      sshSessionMaxRequests: 3,
      sshSessionMaxBurst: 2,
      sshSessionMaxConcurrent: 1,
      sshServiceMaxRequests: 4,
      sshServiceMaxConcurrent: 2,
      globalRequestBudget: 5,
    });

    const now = 1_700_000_000_000;

    // Session A: 1 concurrent allowed; 2nd concurrent denied without consuming counters
    const a1 = await limiter.acquireSshAsync("sessA", now);
    assert.equal(a1.allowed, true);
    const a2 = await limiter.acquireSshAsync("sessA", now);
    assert.equal(a2.allowed, false);
    if (!a2.allowed) assert.equal(a2.reason, "concurrency");

    // Session B & C: Session B gets 2nd aggregate concurrent slot; Session C denied by aggregate concurrency (2)
    const b1 = await limiter.acquireSshAsync("sessB", now);
    assert.equal(b1.allowed, true);
    const c1 = await limiter.acquireSshAsync("sessC", now);
    assert.equal(c1.allowed, false);
    if (!c1.allowed) assert.equal(c1.reason, "concurrency");

    // Release A and B -> leases removed cleanly
    if (a1.allowed) await a1.release();
    if (b1.allowed) await b1.release();

    // New sessions D and E consume remaining aggregate SSH RPM (4 total: A1, B1, D1, E1); F1 denied
    const d1 = await limiter.acquireSshAsync("sessD", now);
    assert.equal(d1.allowed, true);
    if (d1.allowed) await d1.release();
    const e1 = await limiter.acquireSshAsync("sessE", now);
    assert.equal(e1.allowed, true);
    if (e1.allowed) await e1.release();
    const f1 = await limiter.acquireSshAsync("sessF", now);
    assert.equal(f1.allowed, false);

    // Public request shares global budget (4 used by SSH, 5th allowed for public, 6th denied)
    const pub1 = await limiter.acquireAsync("pubClient1", now);
    assert.equal(pub1.allowed, true);
    if (pub1.allowed) await pub1.release();
    const pub2 = await limiter.acquireAsync("pubClient2", now);
    assert.equal(pub2.allowed, false);
    if (!pub2.allowed) assert.equal(pub2.reason, "global_budget");
  } finally {
    globalThis.fetch = prevFetch;
  }

  // Fail-closed Redis error & FailClosedRateLimiter
  const fc = new FailClosedRateLimiter();
  const fcRes = await fc.acquireSshAsync("sessA");
  assert.equal(fcRes.allowed, false);

  // In-memory limiter parity check
  const mem = new InMemoryRateLimiter({ sshSessionMaxConcurrent: 1, sshServiceMaxConcurrent: 2 });
  const m1 = await mem.acquireSshAsync("s1");
  assert.equal(m1.allowed, true);
  const m2 = await mem.acquireSshAsync("s1");
  assert.equal(m2.allowed, false);
  if (m1.allowed) await m1.release();
});
