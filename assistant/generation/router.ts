import { sharedTelemetry } from "../security/telemetry.ts";
import {
  MAX_RETRY_AFTER_WAIT_MS,
  MAX_TRANSIENT_RETRIES_PER_PROVIDER,
  resolveProviderPriority,
} from "./config.ts";
import type { GenerationProvider } from "./interface.ts";
import { GeminiGenerationProvider } from "./providers/gemini.ts";
import { GroqGenerationProvider } from "./providers/groq.ts";
import { LocalFallbackGenerationProvider } from "./providers/local-fallback.ts";
import {
  GenerationError,
  type GenerationErrorCode,
  type GenerationProviderId,
  type GenerationRequest,
  type GenerationResult,
  type GenerationStreamChunk,
} from "./types.ts";

export interface ProviderHealthSnapshot {
  provider: GenerationProviderId;
  state: "closed" | "open" | "half_open";
  consecutiveFailures: number;
  cooldownUntil: number;
  lastErrorCode?: GenerationErrorCode;
}

export interface RouterOptions {
  providers?: Partial<Record<GenerationProviderId, GenerationProvider>>;
  priority?: GenerationProviderId[];
  maxTransientRetries?: number;
  circuitFailureThreshold?: number;
  cooldownMs?: number;
  maxProviderCallsPerHour?: number;
  sleepFn?: (ms: number, signal?: AbortSignal) => Promise<void>;
  nowFn?: () => number;
}

async function defaultSleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return;
  await new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error("Aborted"));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new Error("Aborted"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

export class GenerationRouter {
  private readonly providers: Map<GenerationProviderId, GenerationProvider>;
  private readonly priority: GenerationProviderId[];
  private readonly maxTransientRetries: number;
  private readonly circuitFailureThreshold: number;
  private readonly cooldownMs: number;
  private readonly maxProviderCallsPerHour: number;
  private readonly sleepFn: (ms: number, signal?: AbortSignal) => Promise<void>;
  private readonly nowFn: () => number;
  private readonly health = new Map<
    GenerationProviderId,
    ProviderHealthSnapshot
  >();
  private hostedCallTimestamps: number[] = [];

  constructor(options: RouterOptions = {}) {
    this.providers = new Map<GenerationProviderId, GenerationProvider>([
      ["groq", options.providers?.groq ?? new GroqGenerationProvider()],
      ["gemini", options.providers?.gemini ?? new GeminiGenerationProvider()],
      [
        "local-fallback",
        options.providers?.["local-fallback"] ??
          new LocalFallbackGenerationProvider(),
      ],
    ]);
    this.priority = resolveProviderPriority(options.priority);
    this.maxTransientRetries =
      options.maxTransientRetries ?? MAX_TRANSIENT_RETRIES_PER_PROVIDER;
    this.circuitFailureThreshold = options.circuitFailureThreshold ?? 3;
    this.cooldownMs = options.cooldownMs ?? 30_000;
    this.maxProviderCallsPerHour = options.maxProviderCallsPerHour ?? 300;
    this.sleepFn = options.sleepFn ?? defaultSleep;
    this.nowFn = options.nowFn ?? Date.now;
  }

  private getOrCreateHealth(id: GenerationProviderId): ProviderHealthSnapshot {
    let entry = this.health.get(id);
    if (!entry) {
      entry = {
        provider: id,
        state: "closed",
        consecutiveFailures: 0,
        cooldownUntil: 0,
      };
      this.health.set(id, entry);
    }
    return entry;
  }

  private isCircuitOpen(id: GenerationProviderId): boolean {
    if (id === "local-fallback") return false;
    const entry = this.getOrCreateHealth(id);
    if (entry.state !== "open") return false;
    if (this.nowFn() >= entry.cooldownUntil) {
      entry.state = "half_open";
      return false;
    }
    return true;
  }

  private recordSuccess(id: GenerationProviderId): void {
    const entry = this.getOrCreateHealth(id);
    entry.state = "closed";
    entry.consecutiveFailures = 0;
    entry.cooldownUntil = 0;
    entry.lastErrorCode = undefined;
  }

  private recordFailure(
    id: GenerationProviderId,
    err: GenerationError,
  ): void {
    sharedTelemetry.recordProviderError(id, err.code);
    if (id === "local-fallback") return;
    const entry = this.getOrCreateHealth(id);
    entry.consecutiveFailures += 1;
    entry.lastErrorCode = err.code;

    if (err.code === "RATE_LIMIT" || err.code === "QUOTA_EXHAUSTED") {
      entry.state = "open";
      entry.cooldownUntil =
        this.nowFn() + Math.max(this.cooldownMs, err.retryAfterMs ?? 0);
      return;
    }

    if (
      err.retryable &&
      entry.consecutiveFailures >= this.circuitFailureThreshold
    ) {
      entry.state = "open";
      entry.cooldownUntil = this.nowFn() + this.cooldownMs;
    }
  }

  private consumeHostedBudget(): boolean {
    const now = this.nowFn();
    const cutoff = now - 3_600_000;
    this.hostedCallTimestamps = this.hostedCallTimestamps.filter(
      (t) => t > cutoff,
    );
    if (this.hostedCallTimestamps.length >= this.maxProviderCallsPerHour) {
      return false;
    }
    this.hostedCallTimestamps.push(now);
    return true;
  }

  getProviderHealth(): ProviderHealthSnapshot[] {
    return this.priority.map((id) => ({ ...this.getOrCreateHealth(id) }));
  }

  getOrderedProviders(
    preferred?: GenerationProviderId,
  ): GenerationProvider[] {
    const order = preferred
      ? [preferred, ...this.priority.filter((id) => id !== preferred)]
      : this.priority;
    return order
      .map((id) => this.providers.get(id))
      .filter((p): p is GenerationProvider => Boolean(p));
  }

  async generate(
    request: GenerationRequest,
    preferredProvider?: GenerationProviderId,
  ): Promise<GenerationResult> {
    if (request.signal?.aborted) {
      throw new GenerationError({
        message: "Generation request aborted by caller",
        code: "ABORTED",
        provider: "local-fallback",
        retryable: false,
      });
    }

    const attempts: Array<{
      provider: GenerationProviderId;
      model: string;
      errorCode?: GenerationErrorCode;
    }> = [];

    const ordered = this.getOrderedProviders(preferredProvider);
    let triedHosted = false;

    for (let idx = 0; idx < ordered.length; idx++) {
      const provider = ordered[idx];
      if (!provider.isConfigured()) {
        attempts.push({
          provider: provider.id,
          model: provider.defaultModel,
          errorCode: "CONFIG_ERROR",
        });
        continue;
      }

      if (this.isCircuitOpen(provider.id)) {
        attempts.push({
          provider: provider.id,
          model: provider.defaultModel,
          errorCode: "UNAVAILABLE",
        });
        continue;
      }

      if (provider.id !== "local-fallback" && !this.consumeHostedBudget()) {
        attempts.push({
          provider: provider.id,
          model: provider.defaultModel,
          errorCode: "QUOTA_EXHAUSTED",
        });
        continue;
      }

      const maxAttempts = 1 + this.maxTransientRetries;
      for (let attempt = 0; attempt < maxAttempts; attempt++) {
        try {
          if (provider.id !== "local-fallback") {
            if (request.consumeProviderBudget) {
              const callKind =
                attempt > 0
                  ? "retry"
                  : triedHosted
                    ? "failover"
                    : "generation";
              const allowed = await request.consumeProviderBudget(callKind);
              if (!allowed) {
                attempts.push({
                  provider: provider.id,
                  model: request.model ?? provider.defaultModel,
                  errorCode: "QUOTA_EXHAUSTED",
                });
                break;
              }
            }
            triedHosted = true;
          }
          const result = await provider.generate(request);
          if (!result.text || !result.text.trim()) {
            throw new GenerationError({
              message: `${provider.id} returned an empty completion`,
              code: "UNAVAILABLE",
              provider: provider.id,
              retryable: true,
            });
          }

          this.recordSuccess(provider.id);
          sharedTelemetry.recordProviderSelection(provider.id);

          const isFallback =
            Boolean(result.fallbackUsed) || provider.id === "local-fallback";
          const isFailover = !isFallback && idx > 0 && triedHosted;

          return {
            ...result,
            failoverUsed: isFailover,
            fallbackUsed: isFallback,
            attempts: [
              ...attempts,
              { provider: provider.id, model: result.model },
            ],
          };
        } catch (err) {
          const gErr =
            err instanceof GenerationError
              ? err
              : new GenerationError({
                  message: err instanceof Error ? err.message : String(err),
                  code: "UNKNOWN",
                  provider: provider.id,
                  retryable: false,
                  cause: err,
                });

          if (gErr.code === "ABORTED") {
            throw gErr;
          }

          this.recordFailure(provider.id, gErr);
          attempts.push({
            provider: provider.id,
            model: request.model ?? provider.defaultModel,
            errorCode: gErr.code,
          });

          const canRetry =
            gErr.retryable &&
            attempt + 1 < maxAttempts &&
            (gErr.retryAfterMs === undefined ||
              gErr.retryAfterMs <= MAX_RETRY_AFTER_WAIT_MS);

          if (!canRetry) break;

          const delayMs = gErr.retryAfterMs ?? 250 * (attempt + 1);
          await this.sleepFn(delayMs, request.signal);
        }
      }
    }

    throw new GenerationError({
      message: `All generation providers failed (${attempts.map((a) => `${a.provider}:${a.errorCode}`).join(", ")})`,
      code: "UNAVAILABLE",
      provider: "local-fallback",
      retryable: false,
    });
  }

  async *stream(
    request: GenerationRequest,
    preferredProvider?: GenerationProviderId,
  ): AsyncIterable<GenerationStreamChunk> {
    if (request.signal?.aborted) {
      throw new GenerationError({
        message: "Generation stream aborted by caller",
        code: "ABORTED",
        provider: "local-fallback",
        retryable: false,
      });
    }

    let triedHostedStream = false;
    for (const provider of this.getOrderedProviders(preferredProvider)) {
      if (!provider.isConfigured()) continue;
      if (this.isCircuitOpen(provider.id)) continue;
      if (provider.id !== "local-fallback" && !this.consumeHostedBudget()) {
        continue;
      }
      if (provider.id !== "local-fallback" && request.consumeProviderBudget) {
        const callKind = triedHostedStream ? "failover" : "generation";
        const allowed = await request.consumeProviderBudget(callKind);
        if (!allowed) continue;
      }
      if (provider.id !== "local-fallback") {
        triedHostedStream = true;
      }

      let hasEmittedDelta = false;
      try {
        for await (const chunk of provider.stream(request)) {
          if (chunk.delta && chunk.delta.length > 0) {
            hasEmittedDelta = true;
          }
          yield chunk;
        }
        if (!hasEmittedDelta) {
          throw new GenerationError({
            message: `${provider.id} stream ended with empty output`,
            code: "UNAVAILABLE",
            provider: provider.id,
            retryable: true,
          });
        }
        this.recordSuccess(provider.id);
        sharedTelemetry.recordProviderSelection(provider.id);
        return;
      } catch (err) {
        const gErr =
          err instanceof GenerationError
            ? err
            : new GenerationError({
                message: err instanceof Error ? err.message : String(err),
                code: "UNKNOWN",
                provider: provider.id,
                retryable: false,
                cause: err,
              });

        if (gErr.code === "ABORTED") {
          throw gErr;
        }

        this.recordFailure(provider.id, gErr);

        // Never concatenate a second provider's stream after tokens were already sent.
        if (hasEmittedDelta) {
          sharedTelemetry.recordInterruptedStream();
          throw new GenerationError({
            message: `Stream interrupted mid-response from ${provider.id}: ${gErr.message}`,
            code: "STREAM_INTERRUPTED",
            provider: provider.id,
            retryable: false,
            publicMessage:
              "The response stream was interrupted before completion.",
            cause: gErr,
          });
        }
      }
    }

    throw new GenerationError({
      message: "All streaming generation providers failed before emitting output",
      code: "UNAVAILABLE",
      provider: "local-fallback",
      retryable: false,
    });
  }
}
