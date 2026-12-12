import crypto from "node:crypto";

export interface RateLimitConfig {
  windowMs?: number;
  maxRequestsPerWindow?: number;
  burstWindowMs?: number;
  maxBurstRequests?: number;
  maxConcurrentPerClient?: number;
  globalWindowMs?: number;
  globalRequestBudget?: number;
}

export type RateLimitDecision =
  | {
      allowed: true;
      release: () => void;
    }
  | {
      allowed: false;
      retryAfterSeconds: number;
      reason: "concurrency" | "burst" | "rate_limit" | "global_budget";
    };

export interface AssistantRateLimiter {
  acquire(clientKey: string, now?: number): RateLimitDecision;
  acquireAsync(clientKey: string, now?: number): Promise<RateLimitDecision>;
}

interface ClientBucket {
  timestamps: number[];
  active: number;
}

const PROCESS_SALT = crypto.randomBytes(16).toString("hex");

const DISABLED_VALUES = new Set(["false", "0", "off", "disabled", "no"]);

/**
 * Emergency kill switch controlled by `ASSISTANT_ENABLED`.
 * Defaults to enabled when unset so local development and existing deployments
 * continue working unless explicitly disabled.
 */
export function isAssistantEnabled(): boolean {
  const raw = process.env.ASSISTANT_ENABLED?.trim().toLowerCase();
  if (!raw) return true;
  return !DISABLED_VALUES.has(raw);
}

/**
 * Extracts a privacy-preserving, salted hash of the client identifier.
 * Avoids trusting arbitrary client-spoofed multi-hop X-Forwarded-For chains.
 */
export function extractHashedClientKey(request: Request): string {
  const realIp =
    request.headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim() ||
    request.headers.get("cf-connecting-ip")?.trim() ||
    request.headers.get("x-real-ip")?.trim() ||
    "anonymous";

  return crypto
    .createHash("sha256")
    .update(`${PROCESS_SALT}:${realIp}`)
    .digest("hex")
    .slice(0, 16);
}

/**
 * Instance-local sliding-window + concurrency rate limiter.
 * Used standalone in local/single-instance deployments and as the fail-safe
 * fallback when distributed Redis rate limiting is unconfigured or unreachable.
 */
export class InMemoryRateLimiter implements AssistantRateLimiter {
  private readonly windowMs: number;
  private readonly maxRequestsPerWindow: number;
  private readonly burstWindowMs: number;
  private readonly maxBurstRequests: number;
  private readonly maxConcurrentPerClient: number;
  private readonly globalWindowMs: number;
  private readonly globalRequestBudget: number;

  private readonly clients = new Map<string, ClientBucket>();
  private globalTimestamps: number[] = [];

  constructor(config: RateLimitConfig = {}) {
    this.windowMs = config.windowMs ?? 60_000;
    this.maxRequestsPerWindow = config.maxRequestsPerWindow ?? 12;
    this.burstWindowMs = config.burstWindowMs ?? 10_000;
    this.maxBurstRequests = config.maxBurstRequests ?? 4;
    this.maxConcurrentPerClient = config.maxConcurrentPerClient ?? 2;
    this.globalWindowMs = config.globalWindowMs ?? 3_600_000;
    this.globalRequestBudget = config.globalRequestBudget ?? 200;
  }

  private prune(now: number): void {
    const windowCutoff = now - this.windowMs;
    const globalCutoff = now - this.globalWindowMs;
    this.globalTimestamps = this.globalTimestamps.filter((t) => t > globalCutoff);

    for (const [key, bucket] of this.clients.entries()) {
      bucket.timestamps = bucket.timestamps.filter((t) => t > windowCutoff);
      if (bucket.timestamps.length === 0 && bucket.active === 0) {
        this.clients.delete(key);
      }
    }
  }

  acquire(clientKey: string, now = Date.now()): RateLimitDecision {
    this.prune(now);

    if (this.globalTimestamps.length >= this.globalRequestBudget) {
      const oldest = this.globalTimestamps[0] ?? now;
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((oldest + this.globalWindowMs - now) / 1000),
      );
      return { allowed: false, retryAfterSeconds, reason: "global_budget" };
    }

    let bucket = this.clients.get(clientKey);
    if (!bucket) {
      bucket = { timestamps: [], active: 0 };
      this.clients.set(clientKey, bucket);
    }

    if (bucket.active >= this.maxConcurrentPerClient) {
      return { allowed: false, retryAfterSeconds: 2, reason: "concurrency" };
    }

    const burstCutoff = now - this.burstWindowMs;
    const burstCount = bucket.timestamps.filter((t) => t > burstCutoff).length;
    if (burstCount >= this.maxBurstRequests) {
      return {
        allowed: false,
        retryAfterSeconds: Math.max(1, Math.ceil(this.burstWindowMs / 1000)),
        reason: "burst",
      };
    }

    if (bucket.timestamps.length >= this.maxRequestsPerWindow) {
      const oldest = bucket.timestamps[0] ?? now;
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((oldest + this.windowMs - now) / 1000),
      );
      return { allowed: false, retryAfterSeconds, reason: "rate_limit" };
    }

    bucket.timestamps.push(now);
    bucket.active += 1;
    this.globalTimestamps.push(now);

    let released = false;
    return {
      allowed: true,
      release: () => {
        if (released) return;
        released = true;
        bucket!.active = Math.max(0, bucket!.active - 1);
      },
    };
  }

  async acquireAsync(clientKey: string, now = Date.now()): Promise<RateLimitDecision> {
    return this.acquire(clientKey, now);
  }
}

export interface UpstashRateLimitConfig extends RateLimitConfig {
  restUrl: string;
  restToken: string;
  keyPrefix?: string;
  timeoutMs?: number;
  concurrencyTtlSeconds?: number;
  /**
   * When true (default in production), deny requests if the distributed Redis
   * store is unreachable rather than falling back to per-instance limits that
   * could allow unrestricted hosted inference across serverless instances.
   */
  failClosedOnError?: boolean;
}

/**
 * Pure-fetch Upstash Redis REST distributed rate limiter for serverless deployments.
 * Uses `/multi-exec` so counter increments and TTL expirations run atomically in
 * Redis `MULTI`/`EXEC`, enforcing cross-instance concurrency, burst, per-minute,
 * and global hourly budgets with zero extra runtime dependencies.
 */
export class DistributedRateLimiter implements AssistantRateLimiter {
  private readonly restUrl: string;
  private readonly restToken: string;
  private readonly keyPrefix: string;
  private readonly timeoutMs: number;
  private readonly windowSeconds: number;
  private readonly maxRequestsPerWindow: number;
  private readonly burstSeconds: number;
  private readonly maxBurstRequests: number;
  private readonly maxConcurrentPerClient: number;
  private readonly concurrencyTtlSeconds: number;
  private readonly globalWindowSeconds: number;
  private readonly globalRequestBudget: number;
  private readonly failClosedOnError: boolean;
  private readonly localFallback: InMemoryRateLimiter;

  constructor(config: UpstashRateLimitConfig) {
    this.restUrl = config.restUrl.replace(/\/+$/, "");
    this.restToken = config.restToken;
    this.keyPrefix = config.keyPrefix ?? "assistant:rl";
    this.timeoutMs = config.timeoutMs ?? 1500;
    this.windowSeconds = Math.max(1, Math.ceil((config.windowMs ?? 60_000) / 1000));
    this.maxRequestsPerWindow = config.maxRequestsPerWindow ?? 12;
    this.burstSeconds = Math.max(1, Math.ceil((config.burstWindowMs ?? 10_000) / 1000));
    this.maxBurstRequests = config.maxBurstRequests ?? 4;
    this.maxConcurrentPerClient = config.maxConcurrentPerClient ?? 2;
    this.concurrencyTtlSeconds = Math.max(15, config.concurrencyTtlSeconds ?? 120);
    this.globalWindowSeconds = Math.max(
      1,
      Math.ceil((config.globalWindowMs ?? 3_600_000) / 1000),
    );
    this.globalRequestBudget = config.globalRequestBudget ?? 200;
    this.failClosedOnError =
      config.failClosedOnError ?? process.env.NODE_ENV === "production";
    this.localFallback = new InMemoryRateLimiter(config);
  }

  acquire(clientKey: string, now = Date.now()): RateLimitDecision {
    return this.localFallback.acquire(clientKey, now);
  }

  private async releaseRemoteConcurrency(activeKey: string): Promise<void> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      await fetch(`${this.restUrl}/decr/${encodeURIComponent(activeKey)}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${this.restToken}` },
        signal: controller.signal,
      });
    } catch {
      // TTL expiration guarantees crashed/timed-out slots self-heal.
    } finally {
      clearTimeout(timer);
    }
  }

  async acquireAsync(clientKey: string, now = Date.now()): Promise<RateLimitDecision> {
    // Enforce local concurrency + fast instance protection first.
    const localDecision = this.localFallback.acquire(clientKey, now);
    if (!localDecision.allowed) return localDecision;

    const minBucket = Math.floor(now / (this.windowSeconds * 1000));
    const burstBucket = Math.floor(now / (this.burstSeconds * 1000));
    const hourBucket = Math.floor(now / (this.globalWindowSeconds * 1000));

    const clientKeyWin = `${this.keyPrefix}:c:${clientKey}:${minBucket}`;
    const clientKeyBurst = `${this.keyPrefix}:b:${clientKey}:${burstBucket}`;
    const activeKey = `${this.keyPrefix}:a:${clientKey}`;
    const globalKey = `${this.keyPrefix}:g:${hourBucket}`;

    // Single atomic MULTI/EXEC transaction for counters + TTLs (including concurrency).
    const commands = [
      ["INCR", globalKey],
      ["EXPIRE", globalKey, String(this.globalWindowSeconds + 60)],
      ["INCR", activeKey],
      ["EXPIRE", activeKey, String(this.concurrencyTtlSeconds)],
      ["INCR", clientKeyBurst],
      ["EXPIRE", clientKeyBurst, String(this.burstSeconds + 5)],
      ["INCR", clientKeyWin],
      ["EXPIRE", clientKeyWin, String(this.windowSeconds + 10)],
    ];

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const res = await fetch(`${this.restUrl}/multi-exec`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.restToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(commands),
        signal: controller.signal,
      });

      if (!res.ok) {
        if (this.failClosedOnError) {
          localDecision.release();
          return {
            allowed: false,
            retryAfterSeconds: 30,
            reason: "global_budget",
          };
        }
        return localDecision;
      }

      const data = (await res.json()) as Array<{ result?: unknown }>;
      const globalCount = Number(data[0]?.result ?? 0);
      const activeCount = Number(data[2]?.result ?? 0);
      const burstCount = Number(data[4]?.result ?? 0);
      const windowCount = Number(data[6]?.result ?? 0);

      let released = false;
      const releaseAll = () => {
        if (released) return;
        released = true;
        localDecision.release();
        void this.releaseRemoteConcurrency(activeKey);
      };

      if (globalCount > this.globalRequestBudget) {
        releaseAll();
        return {
          allowed: false,
          retryAfterSeconds: Math.min(300, this.globalWindowSeconds),
          reason: "global_budget",
        };
      }
      if (activeCount > this.maxConcurrentPerClient) {
        releaseAll();
        return {
          allowed: false,
          retryAfterSeconds: 2,
          reason: "concurrency",
        };
      }
      if (burstCount > this.maxBurstRequests) {
        releaseAll();
        return {
          allowed: false,
          retryAfterSeconds: this.burstSeconds,
          reason: "burst",
        };
      }
      if (windowCount > this.maxRequestsPerWindow) {
        releaseAll();
        return {
          allowed: false,
          retryAfterSeconds: this.windowSeconds,
          reason: "rate_limit",
        };
      }

      return { allowed: true, release: releaseAll };
    } catch {
      if (this.failClosedOnError) {
        localDecision.release();
        return {
          allowed: false,
          retryAfterSeconds: 30,
          reason: "global_budget",
        };
      }
      return localDecision;
    } finally {
      clearTimeout(timer);
    }
  }
}

export function createAssistantRateLimiter(
  config: RateLimitConfig = {},
): AssistantRateLimiter {
  const restUrl = process.env.UPSTASH_REDIS_REST_URL?.trim();
  const restToken = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();
  if (restUrl && restToken) {
    return new DistributedRateLimiter({ ...config, restUrl, restToken });
  }
  return new InMemoryRateLimiter(config);
}
