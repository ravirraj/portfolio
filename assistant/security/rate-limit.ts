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

interface ClientBucket {
  timestamps: number[];
  active: number;
}

const PROCESS_SALT = crypto.randomBytes(16).toString("hex");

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
 * Note: On distributed serverless platforms (e.g. Vercel), this enforces
 * per-instance bounds; globally consistent limits require a distributed store
 * such as Upstash Redis.
 */
export class InMemoryRateLimiter {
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
}
