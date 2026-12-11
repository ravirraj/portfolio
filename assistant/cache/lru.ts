interface CacheEntry<V> {
  value: V;
  expiresAt: number;
}

export interface LruCacheOptions {
  maxEntries: number;
  ttlMs: number;
  nowFn?: () => number;
}

/**
 * Bounded in-memory LRU + TTL cache with in-flight concurrent request deduplication.
 * Note: On serverless deployments, caches are instance-local.
 */
export class BoundedTtlCache<V> {
  private readonly maxEntries: number;
  private readonly ttlMs: number;
  private readonly nowFn: () => number;
  private readonly store = new Map<string, CacheEntry<V>>();
  private readonly inflight = new Map<string, Promise<V>>();

  constructor(options: LruCacheOptions) {
    this.maxEntries = Math.max(1, options.maxEntries);
    this.ttlMs = Math.max(1, options.ttlMs);
    this.nowFn = options.nowFn ?? Date.now;
  }

  get(key: string): V | undefined {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    if (this.nowFn() >= entry.expiresAt) {
      this.store.delete(key);
      return undefined;
    }
    // Refresh LRU recency
    this.store.delete(key);
    this.store.set(key, entry);
    return entry.value;
  }

  set(key: string, value: V): void {
    if (this.store.has(key)) {
      this.store.delete(key);
    } else if (this.store.size >= this.maxEntries) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey !== undefined) {
        this.store.delete(oldestKey);
      }
    }
    this.store.set(key, {
      value,
      expiresAt: this.nowFn() + this.ttlMs,
    });
  }

  async getOrComputeInflight(
    key: string,
    compute: () => Promise<V>,
  ): Promise<{ value: V; cacheHit: boolean }> {
    const cached = this.get(key);
    if (cached !== undefined) {
      return { value: cached, cacheHit: true };
    }

    const existing = this.inflight.get(key);
    if (existing) {
      return { value: await existing, cacheHit: true };
    }

    const promise = compute()
      .then((val) => {
        this.set(key, val);
        return val;
      })
      .finally(() => {
        this.inflight.delete(key);
      });

    this.inflight.set(key, promise);
    return { value: await promise, cacheHit: false };
  }

  clear(): void {
    this.store.clear();
    this.inflight.clear();
  }

  get size(): number {
    return this.store.size;
  }
}
