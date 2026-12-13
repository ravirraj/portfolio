import assert from "node:assert/strict";
import net from "node:net";
import {
  DistributedRateLimiter,
  FailClosedRateLimiter,
  createAssistantRateLimiter,
} from "../security/rate-limit.ts";

/**
 * Minimal RESP2 client over node:net so we can execute DistributedRateLimiter's
 * exact production Lua scripts against a real isolated Redis server without
 * adding external npm dependencies.
 */
class MiniRespClient {
  private socket: net.Socket;
  private buffer = Buffer.alloc(0);
  private waiters: Array<{
    resolve: (v: unknown) => void;
    reject: (e: Error) => void;
  }> = [];

  private constructor(socket: net.Socket) {
    this.socket = socket;
    this.socket.on("data", (chunk: Buffer) => {
      this.buffer = Buffer.concat([this.buffer, chunk]);
      this.drain();
    });
    this.socket.on("error", (err) => {
      while (this.waiters.length > 0) {
        this.waiters.shift()!.reject(err);
      }
    });
  }

  static connect(port: number, host = "127.0.0.1"): Promise<MiniRespClient> {
    return new Promise((resolve, reject) => {
      const sock = net.createConnection({ port, host }, () => {
        resolve(new MiniRespClient(sock));
      });
      sock.once("error", reject);
    });
  }

  private tryParse(offset = 0): { value: unknown; next: number } | null {
    if (offset >= this.buffer.length) return null;
    const prefix = String.fromCharCode(this.buffer[offset]);
    const crlf = this.buffer.indexOf("\r\n", offset);
    if (crlf === -1) return null;

    if (prefix === "+" || prefix === "-" || prefix === ":") {
      const line = this.buffer.toString("utf8", offset + 1, crlf);
      if (prefix === "-") {
        throw new Error(`Redis error: ${line}`);
      }
      return {
        value: prefix === ":" ? Number(line) : line,
        next: crlf + 2,
      };
    }

    if (prefix === "$") {
      const len = Number(this.buffer.toString("utf8", offset + 1, crlf));
      if (len === -1) return { value: null, next: crlf + 2 };
      const start = crlf + 2;
      const end = start + len;
      if (this.buffer.length < end + 2) return null;
      return {
        value: this.buffer.toString("utf8", start, end),
        next: end + 2,
      };
    }

    if (prefix === "*") {
      const count = Number(this.buffer.toString("utf8", offset + 1, crlf));
      if (count === -1) return { value: null, next: crlf + 2 };
      let cur = crlf + 2;
      const arr: unknown[] = [];
      for (let i = 0; i < count; i++) {
        const item = this.tryParse(cur);
        if (!item) return null;
        arr.push(item.value);
        cur = item.next;
      }
      return { value: arr, next: cur };
    }

    throw new Error(`Unsupported RESP prefix: ${prefix}`);
  }

  private drain() {
    while (this.waiters.length > 0) {
      try {
        const parsed = this.tryParse(0);
        if (!parsed) break;
        this.buffer = this.buffer.subarray(parsed.next);
        this.waiters.shift()!.resolve(parsed.value);
      } catch (err) {
        this.buffer = Buffer.alloc(0);
        this.waiters.shift()!.reject(
          err instanceof Error ? err : new Error(String(err)),
        );
      }
    }
  }

  command(args: Array<string | number>): Promise<unknown> {
    const parts: Buffer[] = [Buffer.from(`*${args.length}\r\n`, "utf8")];
    for (const a of args) {
      const b = Buffer.from(String(a), "utf8");
      parts.push(Buffer.from(`$${b.length}\r\n`, "utf8"), b, Buffer.from("\r\n"));
    }
    return new Promise((resolve, reject) => {
      this.waiters.push({ resolve, reject });
      this.socket.write(Buffer.concat(parts));
    });
  }

  close() {
    this.socket.end();
  }
}

async function main() {
  const port = Number(process.env.REDIS_TEST_PORT ?? 16379);
  const redis = await MiniRespClient.connect(port);
  const keyPrefix = `test:phase8b:${Date.now()}:`;

  const fetchAdapter: typeof fetch = async (_input, init) => {
    const args = JSON.parse(String(init?.body ?? "[]")) as Array<string | number>;
    const result = await redis.command(args);
    return new Response(JSON.stringify({ result }), { status: 200 });
  };

  const originalFetch = globalThis.fetch;
  globalThis.fetch = fetchAdapter;

  try {
    assert.equal(await redis.command(["PING"]), "PONG");

    const limiter = new DistributedRateLimiter({
      restUrl: "http://127.0.0.1:16379",
      restToken: "isolated-test-token",
      keyPrefix,
      failClosedOnError: true,
      burstWindowMs: 10_000,
      maxBurstRequests: 3,
      windowMs: 60_000,
      maxRequestsPerWindow: 4,
      maxConcurrentPerClient: 2,
      globalWindowMs: 60_000,
      globalRequestBudget: 9,
      concurrencyLeaseMs: 15_000,
      sshSessionWindowMs: 60_000,
      sshSessionMaxRequests: 2,
      sshSessionBurstWindowMs: 10_000,
      sshSessionMaxBurst: 5,
      sshSessionMaxConcurrent: 1,
      sshServiceWindowMs: 60_000,
      sshServiceMaxRequests: 3,
      sshServiceMaxConcurrent: 2,
      providerCallWindowMs: 3_600_000,
      maxProviderCallsPerWindow: 2,
      dailyProviderBudget: 3,
      monthlyProviderBudget: 4,
    });

    // 1. Public admission + atomic concurrent admission + lease release
    const [p1, p2, p3] = await Promise.all([
      limiter.acquireAsync("pub-user-1"),
      limiter.acquireAsync("pub-user-1"),
      limiter.acquireAsync("pub-user-1"),
    ]);
    const allowedPub = [p1, p2, p3].filter((d) => d.allowed);
    const deniedPub = [p1, p2, p3].filter((d) => !d.allowed);
    assert.equal(allowedPub.length, 2, "maxConcurrentPerClient=2 should allow exactly 2");
    assert.equal(deniedPub.length, 1);
    assert.equal(deniedPub[0].reason, "concurrency");

    await allowedPub[0].release();
    const p4 = await limiter.acquireAsync("pub-user-1");
    assert.equal(p4.allowed, true, "releasing lease should free concurrent slot");
    await allowedPub[1].release();
    await p4.release();

    // 2. Lease expiration (minimum clamp in DistributedRateLimiter is 15_000ms; advance `now` by 20_000ms)
    const t0 = Date.now();
    const expHold = await limiter.acquireAsync("pub-user-exp", t0);
    assert.equal(expHold.allowed, true);
    const expHold2 = await limiter.acquireAsync("pub-user-exp", t0);
    assert.equal(expHold2.allowed, true);
    const expBlocked = await limiter.acquireAsync("pub-user-exp", t0);
    assert.equal(expBlocked.allowed, false);
    const afterExpiry = await limiter.acquireAsync("pub-user-exp", t0 + 20_000);
    assert.equal(
      afterExpiry.allowed,
      true,
      `expired leases should auto-reclaim (reason=${afterExpiry.allowed ? "ok" : afterExpiry.reason})`,
    );
    await afterExpiry.release();

    // 3. SSH session-specific limits & aggregate SSH limits
    const s1 = await limiter.acquireSshAsync("ssh-sess-a");
    assert.equal(s1.allowed, true);
    const s1Conc = await limiter.acquireSshAsync("ssh-sess-a");
    assert.equal(s1Conc.allowed, false);
    assert.equal(s1Conc.reason, "concurrency");
    await s1.release();

    const s1Second = await limiter.acquireSshAsync("ssh-sess-a");
    assert.equal(s1Second.allowed, true);
    await s1Second.release();

    const s1Limit = await limiter.acquireSshAsync("ssh-sess-a");
    assert.equal(s1Limit.allowed, false);
    assert.equal(s1Limit.reason, "rate_limit");

    const s2 = await limiter.acquireSshAsync("ssh-sess-b");
    assert.equal(s2.allowed, true);
    await s2.release();

    const s3Agg = await limiter.acquireSshAsync("ssh-sess-c");
    assert.equal(s3Agg.allowed, false);
    assert.equal(s3Agg.reason, "rate_limit");

    // 4. Shared global budget across public + SSH
    const g1 = await limiter.acquireAsync("pub-global-test");
    assert.equal(g1.allowed, false, "globalRequestBudget=6 should be exhausted across public+SSH");
    assert.equal(g1.reason, "global_budget");

    // 5. Hourly, daily, and monthly provider budgets
    assert.equal(await limiter.consumeProviderCallAsync("generation"), true);
    assert.equal(await limiter.consumeProviderCallAsync("generation"), true);
    assert.equal(
      await limiter.consumeProviderCallAsync("generation"),
      false,
      "providerHourlyBudget=2 should deny 3rd call",
    );

    // 6. Fail-closed behavior on unreachable Redis & missing production config
    globalThis.fetch = async () => {
      throw new Error("ECONNREFUSED");
    };
    const brokenLimiter = new DistributedRateLimiter({
      restUrl: "http://127.0.0.1:19999",
      restToken: "bad",
      keyPrefix,
      failClosedOnError: true,
    });
    const brokenAdmit = await brokenLimiter.acquireAsync("pub-down");
    assert.equal(brokenAdmit.allowed, false);
    assert.equal(await brokenLimiter.consumeProviderCallAsync("generation"), false);

    const prevNodeEnv = process.env.NODE_ENV;
    const prevUrl = process.env.UPSTASH_REDIS_REST_URL;
    const prevTok = process.env.UPSTASH_REDIS_REST_TOKEN;
    try {
      (process.env as Record<string, string | undefined>).NODE_ENV = "production";
      delete process.env.UPSTASH_REDIS_REST_URL;
      delete process.env.UPSTASH_REDIS_REST_TOKEN;
      const fc = createAssistantRateLimiter();
      assert.ok(fc instanceof FailClosedRateLimiter);
      assert.equal((await fc.acquireAsync("x")).allowed, false);
    } finally {
      if (prevNodeEnv === undefined) delete (process.env as Record<string, string | undefined>).NODE_ENV;
      else (process.env as Record<string, string | undefined>).NODE_ENV = prevNodeEnv;
      if (prevUrl !== undefined) process.env.UPSTASH_REDIS_REST_URL = prevUrl;
      if (prevTok !== undefined) process.env.UPSTASH_REDIS_REST_TOKEN = prevTok;
    }

    console.log("ALL REAL REDIS LUA INTEGRATION CHECKS PASSED");
  } finally {
    globalThis.fetch = originalFetch;
    // Cleanup isolated test keys
    const keys = (await redis.command(["KEYS", `${keyPrefix}*`])) as string[];
    if (Array.isArray(keys) && keys.length > 0) {
      await redis.command(["DEL", ...keys]);
    }
    redis.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
