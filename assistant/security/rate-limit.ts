import crypto from "node:crypto";

export type ProviderCallKind =
  | "embedding"
  | "rewrite"
  | "generation"
  | "retry"
  | "failover";

export interface RateLimitConfig {
  windowMs?: number;
  maxRequestsPerWindow?: number;
  burstWindowMs?: number;
  maxBurstRequests?: number;
  maxConcurrentPerClient?: number;
  sshSessionWindowMs?: number;
  sshSessionMaxRequests?: number;
  sshSessionBurstWindowMs?: number;
  sshSessionMaxBurst?: number;
  sshSessionMaxConcurrent?: number;
  sshServiceWindowMs?: number;
  sshServiceMaxRequests?: number;
  sshServiceMaxConcurrent?: number;
  globalWindowMs?: number;
  globalRequestBudget?: number;
  dailyRequestBudget?: number;
  providerCallWindowMs?: number;
  maxProviderCallsPerWindow?: number;
  dailyProviderBudget?: number;
  monthlyProviderBudget?: number;
}

export type RateLimitDecision =
  | {
      allowed: true;
      release: () => Promise<void>;
    }
  | {
      allowed: false;
      retryAfterSeconds: number;
      reason: "concurrency" | "burst" | "rate_limit" | "global_budget";
    };

/**
 * Single asynchronous rate-limiting contract.
 * Exposing only `acquireAsync` prevents callers from accidentally invoking a
 * synchronous path that silently bypasses distributed Redis enforcement.
 */
export interface AssistantRateLimiter {
  readonly mode: "distributed" | "in-memory" | "fail-closed";
  acquireAsync(clientKey: string, now?: number): Promise<RateLimitDecision>;
  acquireSshAsync(
    sshSessionKey: string,
    now?: number,
  ): Promise<RateLimitDecision>;
  consumeProviderCallAsync(
    kind: ProviderCallKind,
    now?: number,
  ): Promise<boolean>;
}

interface ClientBucket {
  timestamps: number[];
  activeLeases: Set<string>;
}

const PROCESS_SALT = crypto.randomBytes(16).toString("hex");
const DISABLED_VALUES = new Set(["false", "0", "off", "disabled", "no"]);

/**
 * Atomic check-before-increment Redis Lua admission script.
 * Rejected requests NEVER increment burst, window, or global counters.
 * Concurrency uses a sorted set of unique lease IDs with expiration timestamps
 * so crashed or delayed releases cannot produce negative counters or free newer leases.
 *
 * KEYS: [1]=globalKey, [2]=burstKey, [3]=windowKey, [4]=leaseZsetKey
 * ARGV: [1]=nowMs, [2]=globalBudget, [3]=globalTtlSec, [4]=burstLimit,
 *       [5]=burstTtlSec, [6]=windowLimit, [7]=windowTtlSec,
 *       [8]=maxConcurrent, [9]=leaseTtlMs, [10]=leaseId
 */
export const ADMIT_LUA_SCRIPT = `
local nowMs = tonumber(ARGV[1])
local globalBudget = tonumber(ARGV[2])
local globalTtl = tonumber(ARGV[3])
local burstLimit = tonumber(ARGV[4])
local burstTtl = tonumber(ARGV[5])
local windowLimit = tonumber(ARGV[6])
local windowTtl = tonumber(ARGV[7])
local maxConcurrent = tonumber(ARGV[8])
local leaseTtlMs = tonumber(ARGV[9])
local leaseId = ARGV[10]

redis.call('ZREMRANGEBYSCORE', KEYS[4], '-inf', nowMs)
local active = redis.call('ZCARD', KEYS[4])
if active >= maxConcurrent then
  return {'deny', 'concurrency', 2}
end

local burst = tonumber(redis.call('GET', KEYS[2]) or '0')
if burst >= burstLimit then
  local ttl = redis.call('TTL', KEYS[2])
  if ttl < 1 then ttl = burstTtl end
  return {'deny', 'burst', ttl}
end

local win = tonumber(redis.call('GET', KEYS[3]) or '0')
if win >= windowLimit then
  local ttl = redis.call('TTL', KEYS[3])
  if ttl < 1 then ttl = windowTtl end
  return {'deny', 'rate_limit', ttl}
end

local glob = tonumber(redis.call('GET', KEYS[1]) or '0')
if glob >= globalBudget then
  local ttl = redis.call('TTL', KEYS[1])
  if ttl < 1 then ttl = globalTtl end
  if ttl > 300 then ttl = 300 end
  return {'deny', 'global_budget', ttl}
end

local newGlob = redis.call('INCR', KEYS[1])
if newGlob == 1 then redis.call('EXPIRE', KEYS[1], globalTtl) end

local newBurst = redis.call('INCR', KEYS[2])
if newBurst == 1 then redis.call('EXPIRE', KEYS[2], burstTtl) end

local newWin = redis.call('INCR', KEYS[3])
if newWin == 1 then redis.call('EXPIRE', KEYS[3], windowTtl) end

redis.call('ZADD', KEYS[4], nowMs + leaseTtlMs, leaseId)
redis.call('PEXPIRE', KEYS[4], leaseTtlMs + 5000)

return {'allow', leaseId}
`.trim();

/**
 * Atomic check-before-increment Redis Lua admission script for authenticated SSH requests.
 * Enforces per-session concurrency/burst/window, aggregate SSH service concurrency/window,
 * and shared global hourly budget in a single atomic transaction.
 *
 * KEYS: [1]=globalKey, [2]=sessBurstKey, [3]=sessWinKey, [4]=sessLeaseZset,
 *       [5]=sshAggWinKey, [6]=sshAggLeaseZset
 * ARGV: [1]=nowMs, [2]=globalBudget, [3]=globalTtlSec,
 *       [4]=sessBurstLimit, [5]=sessBurstTtlSec,
 *       [6]=sessWinLimit, [7]=sessWinTtlSec, [8]=sessMaxConc,
 *       [9]=sshAggWinLimit, [10]=sshAggWinTtlSec, [11]=sshAggMaxConc,
 *       [12]=leaseTtlMs, [13]=leaseId
 */
export const ADMIT_SSH_LUA_SCRIPT = `
local nowMs = tonumber(ARGV[1])
local globalBudget = tonumber(ARGV[2])
local globalTtl = tonumber(ARGV[3])
local sessBurstLimit = tonumber(ARGV[4])
local sessBurstTtl = tonumber(ARGV[5])
local sessWinLimit = tonumber(ARGV[6])
local sessWinTtl = tonumber(ARGV[7])
local sessMaxConc = tonumber(ARGV[8])
local sshAggWinLimit = tonumber(ARGV[9])
local sshAggWinTtl = tonumber(ARGV[10])
local sshAggMaxConc = tonumber(ARGV[11])
local leaseTtlMs = tonumber(ARGV[12])
local leaseId = ARGV[13]

redis.call('ZREMRANGEBYSCORE', KEYS[4], '-inf', nowMs)
if redis.call('ZCARD', KEYS[4]) >= sessMaxConc then
  return {'deny', 'concurrency', 2}
end

redis.call('ZREMRANGEBYSCORE', KEYS[6], '-inf', nowMs)
if redis.call('ZCARD', KEYS[6]) >= sshAggMaxConc then
  return {'deny', 'concurrency', 2}
end

if tonumber(redis.call('GET', KEYS[2]) or '0') >= sessBurstLimit then
  local ttl = redis.call('TTL', KEYS[2])
  if ttl < 1 then ttl = sessBurstTtl end
  return {'deny', 'burst', ttl}
end

if tonumber(redis.call('GET', KEYS[3]) or '0') >= sessWinLimit then
  local ttl = redis.call('TTL', KEYS[3])
  if ttl < 1 then ttl = sessWinTtl end
  return {'deny', 'rate_limit', ttl}
end

if tonumber(redis.call('GET', KEYS[5]) or '0') >= sshAggWinLimit then
  local ttl = redis.call('TTL', KEYS[5])
  if ttl < 1 then ttl = sshAggWinTtl end
  return {'deny', 'rate_limit', ttl}
end

if tonumber(redis.call('GET', KEYS[1]) or '0') >= globalBudget then
  local ttl = redis.call('TTL', KEYS[1])
  if ttl < 1 then ttl = globalTtl end
  if ttl > 300 then ttl = 300 end
  return {'deny', 'global_budget', ttl}
end

local ng = redis.call('INCR', KEYS[1])
if ng == 1 then redis.call('EXPIRE', KEYS[1], globalTtl) end

local nb = redis.call('INCR', KEYS[2])
if nb == 1 then redis.call('EXPIRE', KEYS[2], sessBurstTtl) end

local nw = redis.call('INCR', KEYS[3])
if nw == 1 then redis.call('EXPIRE', KEYS[3], sessWinTtl) end

local na = redis.call('INCR', KEYS[5])
if na == 1 then redis.call('EXPIRE', KEYS[5], sshAggWinTtl) end

redis.call('ZADD', KEYS[4], nowMs + leaseTtlMs, leaseId)
redis.call('PEXPIRE', KEYS[4], leaseTtlMs + 5000)
redis.call('ZADD', KEYS[6], nowMs + leaseTtlMs, leaseId)
redis.call('PEXPIRE', KEYS[6], leaseTtlMs + 5000)

return {'allow', leaseId}
`.trim();

/**
 * Atomic check-before-increment Redis Lua script for global upstream provider calls
 * (embeddings, query rewriting, generation, retries, and failover) across hourly,
 * daily, and monthly windows.
 *
 * KEYS: [1]=hourlyKey, [2]=dailyKey, [3]=monthlyKey
 * ARGV: [1]=hourlyLimit, [2]=hourlyTtlSec, [3]=dailyLimit, [4]=dailyTtlSec,
 *       [5]=monthlyLimit, [6]=monthlyTtlSec
 */
export const PROVIDER_BUDGET_LUA_SCRIPT = `
local hLimit = tonumber(ARGV[1])
local hTtl = tonumber(ARGV[2])
local dLimit = tonumber(ARGV[3])
local dTtl = tonumber(ARGV[4])
local mLimit = tonumber(ARGV[5])
local mTtl = tonumber(ARGV[6])

if tonumber(redis.call('GET', KEYS[1]) or '0') >= hLimit then return 0 end
if KEYS[2] and dLimit > 0 and tonumber(redis.call('GET', KEYS[2]) or '0') >= dLimit then return 0 end
if KEYS[3] and mLimit > 0 and tonumber(redis.call('GET', KEYS[3]) or '0') >= mLimit then return 0 end

local nh = redis.call('INCR', KEYS[1])
if nh == 1 then redis.call('EXPIRE', KEYS[1], hTtl) end

if KEYS[2] and dLimit > 0 then
  local nd = redis.call('INCR', KEYS[2])
  if nd == 1 then redis.call('EXPIRE', KEYS[2], dTtl) end
end
if KEYS[3] and mLimit > 0 then
  local nm = redis.call('INCR', KEYS[3])
  if nm == 1 then redis.call('EXPIRE', KEYS[3], mTtl) end
end
return 1
`.trim();

/**
 * Emergency kill switch controlled by `ASSISTANT_ENABLED`.
 * Defaults to enabled when unset; disabled when set to false/0/off/disabled/no.
 */
export function isAssistantEnabled(): boolean {
  const raw = process.env.ASSISTANT_ENABLED?.trim().toLowerCase();
  if (!raw) return true;
  return !DISABLED_VALUES.has(raw);
}

let warnedMissingClientSecret = false;

export function resolveClientIdSecret(): string {
  const dedicated = process.env.ASSISTANT_CLIENT_ID_SECRET?.trim();
  if (dedicated) return dedicated;

  const redisToken = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();
  if (redisToken) {
    if (process.env.NODE_ENV === "production" && !warnedMissingClientSecret) {
      warnedMissingClientSecret = true;
      console.warn(
        "[assistant] ASSISTANT_CLIENT_ID_SECRET is not set; using derived key.",
      );
    }
    return crypto
      .createHmac("sha256", redisToken)
      .update("assistant:client-id-secret:v1")
      .digest("hex");
  }

  return PROCESS_SALT;
}

function sanitizeIpHeader(raw: string | null | undefined): string {
  if (!raw) return "";
  const first = raw.split(",")[0]?.trim() ?? "";
  // Strip control characters and bound length to avoid malformed header abuse.
  return first.replace(/[\x00-\x1f\x7f]/g, "").slice(0, 64);
}

/**
 * Extracts a privacy-preserving, stable HMAC-SHA256 hash of the client IP.
 * Uses `ASSISTANT_CLIENT_ID_SECRET` (or `UPSTASH_REDIS_REST_TOKEN` fallback) so
 * distributed serverless instances produce identical keys for the same client.
 * Avoids trusting arbitrary client-spoofed multi-hop X-Forwarded-For chains.
 */
export function extractHashedClientKey(request: Request): string {
  const realIp =
    sanitizeIpHeader(request.headers.get("x-vercel-forwarded-for")) ||
    sanitizeIpHeader(request.headers.get("cf-connecting-ip")) ||
    sanitizeIpHeader(request.headers.get("x-real-ip")) ||
    "anonymous";

  return crypto
    .createHmac("sha256", resolveClientIdSecret())
    .update(realIp)
    .digest("hex")
    .slice(0, 16);
}

/**
 * Fail-closed limiter used in production when distributed Redis protection is
 * missing (and `ALLOW_IN_MEMORY_RATE_LIMIT` is not explicitly enabled).
 */
export class FailClosedRateLimiter implements AssistantRateLimiter {
  readonly mode = "fail-closed" as const;

  async acquireAsync(
    _clientKey: string,
    _now?: number,
  ): Promise<RateLimitDecision> {
    void _clientKey;
    void _now;
    return {
      allowed: false,
      retryAfterSeconds: 60,
      reason: "global_budget",
    };
  }

  async acquireSshAsync(
    _sshSessionKey: string,
    _now?: number,
  ): Promise<RateLimitDecision> {
    void _sshSessionKey;
    void _now;
    return {
      allowed: false,
      retryAfterSeconds: 60,
      reason: "global_budget",
    };
  }

  async consumeProviderCallAsync(
    _kind: ProviderCallKind,
    _now?: number,
  ): Promise<boolean> {
    void _kind;
    void _now;
    return false;
  }
}

/**
 * Instance-local sliding-window + unique-lease concurrency limiter for local
 * development and unit tests. Do NOT treat this as distributed quota protection.
 */
export class InMemoryRateLimiter implements AssistantRateLimiter {
  readonly mode = "in-memory" as const;
  private readonly windowMs: number;
  private readonly maxRequestsPerWindow: number;
  private readonly burstWindowMs: number;
  private readonly maxBurstRequests: number;
  private readonly maxConcurrentPerClient: number;
  private readonly globalWindowMs: number;
  private readonly globalRequestBudget: number;
  private readonly providerCallWindowMs: number;
  private readonly maxProviderCallsPerWindow: number;

  private readonly clients = new Map<string, ClientBucket>();
  private readonly sshAggTimestamps: number[] = [];
  private readonly sshAggLeases = new Set<string>();
  private readonly sshSessionWindowMs: number;
  private readonly sshSessionMaxRequests: number;
  private readonly sshSessionBurstWindowMs: number;
  private readonly sshSessionMaxBurst: number;
  private readonly sshSessionMaxConcurrent: number;
  private readonly sshServiceWindowMs: number;
  private readonly sshServiceMaxRequests: number;
  private readonly sshServiceMaxConcurrent: number;
  private globalTimestamps: number[] = [];
  private providerCallTimestamps: number[] = [];

  constructor(config: RateLimitConfig = {}) {
    this.windowMs = config.windowMs ?? 60_000;
    this.maxRequestsPerWindow = config.maxRequestsPerWindow ?? 12;
    this.burstWindowMs = config.burstWindowMs ?? 10_000;
    this.maxBurstRequests = config.maxBurstRequests ?? 4;
    this.maxConcurrentPerClient = config.maxConcurrentPerClient ?? 2;
    this.sshSessionWindowMs = config.sshSessionWindowMs ?? 60_000;
    this.sshSessionMaxRequests =
      config.sshSessionMaxRequests ??
      parsePositiveIntEnv("ASSISTANT_SSH_SESSION_RPM", 3);
    this.sshSessionBurstWindowMs = config.sshSessionBurstWindowMs ?? 10_000;
    this.sshSessionMaxBurst =
      config.sshSessionMaxBurst ??
      parsePositiveIntEnv("ASSISTANT_SSH_SESSION_BURST", 2);
    this.sshSessionMaxConcurrent =
      config.sshSessionMaxConcurrent ??
      parsePositiveIntEnv("ASSISTANT_SSH_SESSION_MAX_CONCURRENT", 1);
    this.sshServiceWindowMs = config.sshServiceWindowMs ?? 60_000;
    this.sshServiceMaxRequests =
      config.sshServiceMaxRequests ??
      parsePositiveIntEnv("ASSISTANT_SSH_SERVICE_RPM", 10);
    this.sshServiceMaxConcurrent =
      config.sshServiceMaxConcurrent ??
      parsePositiveIntEnv("ASSISTANT_SSH_SERVICE_MAX_CONCURRENT", 2);
    this.globalWindowMs = config.globalWindowMs ?? 3_600_000;
    this.globalRequestBudget = config.globalRequestBudget ?? 200;
    this.providerCallWindowMs = config.providerCallWindowMs ?? 3_600_000;
    this.maxProviderCallsPerWindow = config.maxProviderCallsPerWindow ?? 300;
  }

  private prune(now: number): void {
    const windowCutoff = now - this.windowMs;
    const globalCutoff = now - this.globalWindowMs;
    const providerCutoff = now - this.providerCallWindowMs;
    this.globalTimestamps = this.globalTimestamps.filter((t) => t > globalCutoff);
    this.providerCallTimestamps = this.providerCallTimestamps.filter(
      (t) => t > providerCutoff,
    );

    for (const [key, bucket] of this.clients.entries()) {
      bucket.timestamps = bucket.timestamps.filter((t) => t > windowCutoff);
      if (bucket.timestamps.length === 0 && bucket.activeLeases.size === 0) {
        this.clients.delete(key);
      }
    }
  }

  acquire(clientKey: string, now = Date.now()): RateLimitDecision {
    this.prune(now);

    let bucket = this.clients.get(clientKey);
    if (!bucket) {
      bucket = { timestamps: [], activeLeases: new Set() };
      this.clients.set(clientKey, bucket);
    }

    if (bucket.activeLeases.size >= this.maxConcurrentPerClient) {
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

    if (this.globalTimestamps.length >= this.globalRequestBudget) {
      const oldest = this.globalTimestamps[0] ?? now;
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((oldest + this.globalWindowMs - now) / 1000),
      );
      return { allowed: false, retryAfterSeconds, reason: "global_budget" };
    }

    const leaseId = crypto.randomUUID();
    bucket.timestamps.push(now);
    bucket.activeLeases.add(leaseId);
    this.globalTimestamps.push(now);

    let released = false;
    return {
      allowed: true,
      release: async () => {
        if (released) return;
        released = true;
        bucket!.activeLeases.delete(leaseId);
      },
    };
  }

  async acquireAsync(
    clientKey: string,
    now = Date.now(),
  ): Promise<RateLimitDecision> {
    return this.acquire(clientKey, now);
  }

  async acquireSshAsync(
    sshSessionKey: string,
    now = Date.now(),
  ): Promise<RateLimitDecision> {
    this.prune(now);
    const aggCutoff = now - this.sshServiceWindowMs;
    while (
      this.sshAggTimestamps.length > 0 &&
      this.sshAggTimestamps[0]! <= aggCutoff
    ) {
      this.sshAggTimestamps.shift();
    }

    const nsKey = `ssh:${sshSessionKey}`;
    let bucket = this.clients.get(nsKey);
    if (!bucket) {
      bucket = { timestamps: [], activeLeases: new Set() };
      this.clients.set(nsKey, bucket);
    }

    if (bucket.activeLeases.size >= this.sshSessionMaxConcurrent) {
      return { allowed: false, retryAfterSeconds: 2, reason: "concurrency" };
    }
    if (this.sshAggLeases.size >= this.sshServiceMaxConcurrent) {
      return { allowed: false, retryAfterSeconds: 2, reason: "concurrency" };
    }

    const burstCutoff = now - this.sshSessionBurstWindowMs;
    const burstCount = bucket.timestamps.filter((t) => t > burstCutoff).length;
    if (burstCount >= this.sshSessionMaxBurst) {
      return {
        allowed: false,
        retryAfterSeconds: Math.max(
          1,
          Math.ceil(this.sshSessionBurstWindowMs / 1000),
        ),
        reason: "burst",
      };
    }

    const sessCutoff = now - this.sshSessionWindowMs;
    const sessCount = bucket.timestamps.filter((t) => t > sessCutoff).length;
    if (sessCount >= this.sshSessionMaxRequests) {
      return {
        allowed: false,
        retryAfterSeconds: Math.max(1, Math.ceil(this.sshSessionWindowMs / 1000)),
        reason: "rate_limit",
      };
    }

    if (this.sshAggTimestamps.length >= this.sshServiceMaxRequests) {
      const oldest = this.sshAggTimestamps[0] ?? now;
      return {
        allowed: false,
        retryAfterSeconds: Math.max(
          1,
          Math.ceil((oldest + this.sshServiceWindowMs - now) / 1000),
        ),
        reason: "rate_limit",
      };
    }

    if (this.globalTimestamps.length >= this.globalRequestBudget) {
      const oldest = this.globalTimestamps[0] ?? now;
      return {
        allowed: false,
        retryAfterSeconds: Math.max(
          1,
          Math.ceil((oldest + this.globalWindowMs - now) / 1000),
        ),
        reason: "global_budget",
      };
    }

    const leaseId = crypto.randomUUID();
    bucket.timestamps.push(now);
    bucket.activeLeases.add(leaseId);
    this.sshAggTimestamps.push(now);
    this.sshAggLeases.add(leaseId);
    this.globalTimestamps.push(now);

    let released = false;
    return {
      allowed: true,
      release: async () => {
        if (released) return;
        released = true;
        bucket!.activeLeases.delete(leaseId);
        this.sshAggLeases.delete(leaseId);
      },
    };
  }

  async consumeProviderCallAsync(
    _kind: ProviderCallKind,
    now = Date.now(),
  ): Promise<boolean> {
    this.prune(now);
    if (this.providerCallTimestamps.length >= this.maxProviderCallsPerWindow) {
      return false;
    }
    this.providerCallTimestamps.push(now);
    return true;
  }
}

export interface UpstashRateLimitConfig extends RateLimitConfig {
  restUrl: string;
  restToken: string;
  keyPrefix?: string;
  timeoutMs?: number;
  concurrencyLeaseMs?: number;
  /** Defaults to true in production; denies requests if Redis is unreachable. */
  failClosedOnError?: boolean;
}

/**
 * Pure-fetch Upstash Redis REST distributed rate limiter using atomic Lua `EVAL`.
 * Enforces cross-instance check-before-increment admission (burst, window, global),
 * unique expiring concurrency leases (`ZADD`/`ZREM`), and global upstream provider
 * call budgets with zero extra runtime dependencies.
 */
export class DistributedRateLimiter implements AssistantRateLimiter {
  readonly mode = "distributed" as const;
  private readonly restUrl: string;
  private readonly restToken: string;
  private readonly keyPrefix: string;
  private readonly timeoutMs: number;
  private readonly windowSeconds: number;
  private readonly maxRequestsPerWindow: number;
  private readonly burstSeconds: number;
  private readonly maxBurstRequests: number;
  private readonly maxConcurrentPerClient: number;
  private readonly concurrencyLeaseMs: number;
  private readonly sshSessionWindowSeconds: number;
  private readonly sshSessionMaxRequests: number;
  private readonly sshSessionBurstSeconds: number;
  private readonly sshSessionMaxBurst: number;
  private readonly sshSessionMaxConcurrent: number;
  private readonly sshServiceWindowSeconds: number;
  private readonly sshServiceMaxRequests: number;
  private readonly sshServiceMaxConcurrent: number;
  private readonly globalWindowSeconds: number;
  private readonly globalRequestBudget: number;
  private readonly providerCallWindowSeconds: number;
  private readonly maxProviderCallsPerWindow: number;
  private readonly dailyProviderBudget: number;
  private readonly monthlyProviderBudget: number;
  private readonly failClosedOnError: boolean;
  private readonly localFallback: InMemoryRateLimiter;

  constructor(config: UpstashRateLimitConfig) {
    this.restUrl = config.restUrl.replace(/\/+$/, "");
    this.restToken = config.restToken;
    this.keyPrefix = config.keyPrefix ?? "assistant:rl";
    this.timeoutMs = config.timeoutMs ?? 4000;
    this.windowSeconds = Math.max(
      1,
      Math.ceil((config.windowMs ?? 60_000) / 1000),
    );
    this.maxRequestsPerWindow = config.maxRequestsPerWindow ?? 12;
    this.burstSeconds = Math.max(
      1,
      Math.ceil((config.burstWindowMs ?? 10_000) / 1000),
    );
    this.maxBurstRequests = config.maxBurstRequests ?? 4;
    this.maxConcurrentPerClient = config.maxConcurrentPerClient ?? 2;
    this.sshSessionWindowSeconds = Math.max(
      1,
      Math.ceil((config.sshSessionWindowMs ?? 60_000) / 1000),
    );
    this.sshSessionMaxRequests =
      config.sshSessionMaxRequests ??
      parsePositiveIntEnv("ASSISTANT_SSH_SESSION_RPM", 3);
    this.sshSessionBurstSeconds = Math.max(
      1,
      Math.ceil((config.sshSessionBurstWindowMs ?? 10_000) / 1000),
    );
    this.sshSessionMaxBurst =
      config.sshSessionMaxBurst ??
      parsePositiveIntEnv("ASSISTANT_SSH_SESSION_BURST", 2);
    this.sshSessionMaxConcurrent =
      config.sshSessionMaxConcurrent ??
      parsePositiveIntEnv("ASSISTANT_SSH_SESSION_MAX_CONCURRENT", 1);
    this.sshServiceWindowSeconds = Math.max(
      1,
      Math.ceil((config.sshServiceWindowMs ?? 60_000) / 1000),
    );
    this.sshServiceMaxRequests =
      config.sshServiceMaxRequests ??
      parsePositiveIntEnv("ASSISTANT_SSH_SERVICE_RPM", 10);
    this.sshServiceMaxConcurrent =
      config.sshServiceMaxConcurrent ??
      parsePositiveIntEnv("ASSISTANT_SSH_SERVICE_MAX_CONCURRENT", 2);
    this.concurrencyLeaseMs = Math.max(15_000, config.concurrencyLeaseMs ?? 120_000);
    this.globalWindowSeconds = Math.max(
      1,
      Math.ceil((config.globalWindowMs ?? 3_600_000) / 1000),
    );
    this.globalRequestBudget =
      config.globalRequestBudget ??
      parsePositiveIntEnv("ASSISTANT_GLOBAL_HOURLY_BUDGET", 200);
    this.providerCallWindowSeconds = Math.max(
      1,
      Math.ceil((config.providerCallWindowMs ?? 3_600_000) / 1000),
    );
    this.maxProviderCallsPerWindow =
      config.maxProviderCallsPerWindow ??
      parsePositiveIntEnv("ASSISTANT_PROVIDER_HOURLY_BUDGET", 300);
    this.dailyProviderBudget =
      config.dailyProviderBudget ??
      parsePositiveIntEnv("ASSISTANT_PROVIDER_DAILY_BUDGET", 1500);
    this.monthlyProviderBudget =
      config.monthlyProviderBudget ??
      parsePositiveIntEnv("ASSISTANT_PROVIDER_MONTHLY_BUDGET", 30_000);
    this.failClosedOnError =
      config.failClosedOnError ?? process.env.NODE_ENV === "production";
    this.localFallback = new InMemoryRateLimiter(config);
  }

  private async runRedisCommand(command: string[]): Promise<unknown> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const res = await fetch(this.restUrl, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.restToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(command),
        signal: controller.signal,
      });
      if (!res.ok) {
        throw new Error(`Redis REST HTTP ${res.status}`);
      }
      const data = (await res.json()) as { result?: unknown; error?: string };
      if (data.error) {
        throw new Error(`Redis error: ${data.error}`);
      }
      return data.result;
    } finally {
      clearTimeout(timer);
    }
  }

  private async releaseLease(
    leaseZsetKey: string,
    leaseId: string,
  ): Promise<void> {
    try {
      await this.runRedisCommand(["ZREM", leaseZsetKey, leaseId]);
    } catch {
      // Unique lease expiration in Redis guarantees self-healing if release fails.
    }
  }

  async acquireAsync(
    clientKey: string,
    now = Date.now(),
  ): Promise<RateLimitDecision> {
    const minBucket = Math.floor(now / (this.windowSeconds * 1000));
    const burstBucket = Math.floor(now / (this.burstSeconds * 1000));
    const hourBucket = Math.floor(now / (this.globalWindowSeconds * 1000));

    const globalKey = `${this.keyPrefix}:g:${hourBucket}`;
    const burstKey = `${this.keyPrefix}:b:${clientKey}:${burstBucket}`;
    const windowKey = `${this.keyPrefix}:c:${clientKey}:${minBucket}`;
    const leaseZsetKey = `${this.keyPrefix}:l:${clientKey}`;
    const leaseId = crypto.randomUUID();

    try {
      const result = await this.runRedisCommand([
        "EVAL",
        ADMIT_LUA_SCRIPT,
        "4",
        globalKey,
        burstKey,
        windowKey,
        leaseZsetKey,
        String(now),
        String(this.globalRequestBudget),
        String(this.globalWindowSeconds),
        String(this.maxBurstRequests),
        String(this.burstSeconds),
        String(this.maxRequestsPerWindow),
        String(this.windowSeconds),
        String(this.maxConcurrentPerClient),
        String(this.concurrencyLeaseMs),
        leaseId,
      ]);

      if (!Array.isArray(result) || result.length < 2) {
        throw new Error("Malformed Redis EVAL response");
      }

      if (result[0] !== "allow") {
        const reason = String(result[1]) as
          | "concurrency"
          | "burst"
          | "rate_limit"
          | "global_budget";
        const retryAfterSeconds = Math.max(1, Number(result[2] ?? 2));
        return { allowed: false, retryAfterSeconds, reason };
      }

      let released = false;
      return {
        allowed: true,
        release: async () => {
          if (released) return;
          released = true;
          await this.releaseLease(leaseZsetKey, leaseId);
        },
      };
    } catch {
      if (this.failClosedOnError) {
        return {
          allowed: false,
          retryAfterSeconds: 30,
          reason: "global_budget",
        };
      }
      return this.localFallback.acquireAsync(clientKey, now);
    }
  }

  async acquireSshAsync(
    sshSessionKey: string,
    now = Date.now(),
  ): Promise<RateLimitDecision> {
    const sessMinBucket = Math.floor(now / (this.sshSessionWindowSeconds * 1000));
    const sessBurstBucket = Math.floor(
      now / (this.sshSessionBurstSeconds * 1000),
    );
    const aggMinBucket = Math.floor(now / (this.sshServiceWindowSeconds * 1000));
    const hourBucket = Math.floor(now / (this.globalWindowSeconds * 1000));

    const globalKey = `${this.keyPrefix}:g:${hourBucket}`;
    const sessBurstKey = `${this.keyPrefix}:ssh:b:${sshSessionKey}:${sessBurstBucket}`;
    const sessWinKey = `${this.keyPrefix}:ssh:c:${sshSessionKey}:${sessMinBucket}`;
    const sessLeaseZset = `${this.keyPrefix}:ssh:l:${sshSessionKey}`;
    const sshAggWinKey = `${this.keyPrefix}:ssh:agg:${aggMinBucket}`;
    const sshAggLeaseZset = `${this.keyPrefix}:ssh:aggl`;
    const leaseId = crypto.randomUUID();

    try {
      const result = await this.runRedisCommand([
        "EVAL",
        ADMIT_SSH_LUA_SCRIPT,
        "6",
        globalKey,
        sessBurstKey,
        sessWinKey,
        sessLeaseZset,
        sshAggWinKey,
        sshAggLeaseZset,
        String(now),
        String(this.globalRequestBudget),
        String(this.globalWindowSeconds),
        String(this.sshSessionMaxBurst),
        String(this.sshSessionBurstSeconds),
        String(this.sshSessionMaxRequests),
        String(this.sshSessionWindowSeconds),
        String(this.sshSessionMaxConcurrent),
        String(this.sshServiceMaxRequests),
        String(this.sshServiceWindowSeconds),
        String(this.sshServiceMaxConcurrent),
        String(this.concurrencyLeaseMs),
        leaseId,
      ]);

      if (!Array.isArray(result) || result.length < 2) {
        throw new Error("Malformed Redis EVAL response");
      }

      if (result[0] !== "allow") {
        const reason = String(result[1]) as
          | "concurrency"
          | "burst"
          | "rate_limit"
          | "global_budget";
        const retryAfterSeconds = Math.max(1, Number(result[2] ?? 2));
        return { allowed: false, retryAfterSeconds, reason };
      }

      let released = false;
      return {
        allowed: true,
        release: async () => {
          if (released) return;
          released = true;
          await Promise.all([
            this.releaseLease(sessLeaseZset, leaseId),
            this.releaseLease(sshAggLeaseZset, leaseId),
          ]);
        },
      };
    } catch {
      if (this.failClosedOnError) {
        return {
          allowed: false,
          retryAfterSeconds: 30,
          reason: "global_budget",
        };
      }
      return this.localFallback.acquireSshAsync(sshSessionKey, now);
    }
  }

  async consumeProviderCallAsync(
    _kind: ProviderCallKind,
    now = Date.now(),
  ): Promise<boolean> {
    const bucket = Math.floor(now / (this.providerCallWindowSeconds * 1000));
    const dayBucket = Math.floor(now / 86_400_000);
    const monthBucket = new Date(now).toISOString().slice(0, 7);
    const hourlyKey = `${this.keyPrefix}:provider:${bucket}`;
    const dailyKey = `${this.keyPrefix}:provider:d:${dayBucket}`;
    const monthlyKey = `${this.keyPrefix}:provider:m:${monthBucket}`;
    try {
      const res = await this.runRedisCommand([
        "EVAL",
        PROVIDER_BUDGET_LUA_SCRIPT,
        "3",
        hourlyKey,
        dailyKey,
        monthlyKey,
        String(this.maxProviderCallsPerWindow),
        String(this.providerCallWindowSeconds),
        String(this.dailyProviderBudget),
        "86400",
        String(this.monthlyProviderBudget),
        "2678400",
      ]);
      return Number(res) === 1;
    } catch {
      if (this.failClosedOnError) return false;
      return this.localFallback.consumeProviderCallAsync(_kind, now);
    }
  }
}

function parsePositiveIntEnv(name: string, fallback: number): number {
  const raw = process.env[name]?.trim();
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export function createAssistantRateLimiter(
  config: RateLimitConfig = {},
): AssistantRateLimiter {
  const restUrl = process.env.UPSTASH_REDIS_REST_URL?.trim();
  const restToken = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();
  if (restUrl && restToken) {
    return new DistributedRateLimiter({ ...config, restUrl, restToken });
  }

  const allowLocalInProd =
    process.env.ALLOW_IN_MEMORY_RATE_LIMIT?.trim().toLowerCase() === "true";
  if (process.env.NODE_ENV === "production" && !allowLocalInProd) {
    return new FailClosedRateLimiter();
  }

  return new InMemoryRateLimiter(config);
}
