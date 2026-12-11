export interface TelemetrySnapshot {
  requestCount: number;
  rateLimitedCount: number;
  cacheHits: {
    embedding: number;
    retrieval: number;
    answer: number;
  };
  cacheMisses: {
    embedding: number;
    retrieval: number;
    answer: number;
  };
  fastPathHits: number;
  providerSelections: Record<string, number>;
  providerErrors: Record<string, number>;
  degradedRetrievalCount: number;
  interruptedStreams: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  latencyP50Ms: number;
  latencyP95Ms: number;
}

const MAX_LATENCY_SAMPLES = 200;

export class AssistantTelemetry {
  private requestCount = 0;
  private rateLimitedCount = 0;
  private cacheHits = { embedding: 0, retrieval: 0, answer: 0 };
  private cacheMisses = { embedding: 0, retrieval: 0, answer: 0 };
  private fastPathHits = 0;
  private providerSelections: Record<string, number> = {};
  private providerErrors: Record<string, number> = {};
  private degradedRetrievalCount = 0;
  private interruptedStreams = 0;
  private totalInputTokens = 0;
  private totalOutputTokens = 0;
  private latencySamples: number[] = [];

  recordRequest(): void {
    this.requestCount++;
  }

  recordRateLimited(): void {
    this.rateLimitedCount++;
  }

  recordCacheHit(kind: "embedding" | "retrieval" | "answer"): void {
    this.cacheHits[kind]++;
  }

  recordCacheMiss(kind: "embedding" | "retrieval" | "answer"): void {
    this.cacheMisses[kind]++;
  }

  recordFastPathHit(): void {
    this.fastPathHits++;
  }

  recordProviderSelection(provider: string): void {
    this.providerSelections[provider] =
      (this.providerSelections[provider] ?? 0) + 1;
  }

  recordProviderError(provider: string, code: string): void {
    const key = `${provider}:${code}`;
    this.providerErrors[key] = (this.providerErrors[key] ?? 0) + 1;
  }

  recordDegradedRetrieval(): void {
    this.degradedRetrievalCount++;
  }

  recordInterruptedStream(): void {
    this.interruptedStreams++;
  }

  recordUsageAndLatency(
    latencyMs: number,
    inputTokens = 0,
    outputTokens = 0,
  ): void {
    this.totalInputTokens += inputTokens;
    this.totalOutputTokens += outputTokens;
    this.latencySamples.push(latencyMs);
    if (this.latencySamples.length > MAX_LATENCY_SAMPLES) {
      this.latencySamples.shift();
    }
  }

  getSnapshot(): TelemetrySnapshot {
    const sorted = [...this.latencySamples].sort((a, b) => a - b);
    const p50 =
      sorted.length > 0 ? sorted[Math.floor(sorted.length * 0.5)]! : 0;
    const p95 =
      sorted.length > 0
        ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))]!
        : 0;

    return {
      requestCount: this.requestCount,
      rateLimitedCount: this.rateLimitedCount,
      cacheHits: { ...this.cacheHits },
      cacheMisses: { ...this.cacheMisses },
      fastPathHits: this.fastPathHits,
      providerSelections: { ...this.providerSelections },
      providerErrors: { ...this.providerErrors },
      degradedRetrievalCount: this.degradedRetrievalCount,
      interruptedStreams: this.interruptedStreams,
      totalInputTokens: this.totalInputTokens,
      totalOutputTokens: this.totalOutputTokens,
      latencyP50Ms: p50,
      latencyP95Ms: p95,
    };
  }
}

export const sharedTelemetry = new AssistantTelemetry();
