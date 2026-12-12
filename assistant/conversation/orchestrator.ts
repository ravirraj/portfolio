import { BoundedTtlCache } from "../cache/lru.ts";
import {
  validateCitations,
  type ValidatedCitation,
} from "../generation/citations.ts";
import { buildAssistantMessages } from "../generation/prompt.ts";
import { GenerationRouter } from "../generation/router.ts";
import {
  GenerationError,
  type AssistantAnswerStatus,
  type GenerationProviderId,
  type StructuredAssistantOutput,
  type TokenUsage,
} from "../generation/types.ts";
import { HybridRetriever } from "../retrieval/retrieve.ts";
import type {
  ContextStrategy,
  RetrievalMode,
  RetrievalResponse,
  RetrievedChunkResult,
} from "../retrieval/types.ts";
import { sharedTelemetry } from "../security/telemetry.ts";
import { tryFactualFastPath } from "./fast-path.ts";
import type { ConversationMessage } from "./history.ts";
import {
  classifyQueryScope,
  type QueryIntent,
  type QueryScope,
} from "./intent.ts";
import {
  detectResponseLanguage,
  type ResponseLanguage,
} from "./language.ts";
import { rewriteQuery } from "./rewrite.ts";

const PROMPT_CACHE_VERSION = "p6-v3";

export interface AssistantTurnRequest {
  query: string;
  history?: ConversationMessage[];
  retrievalMode?: RetrievalMode;
  strategy?: ContextStrategy | "auto";
  preferredProvider?: GenerationProviderId;
  signal?: AbortSignal;
  structuredOutput?: boolean;
}

export interface AssistantTurnResponse {
  answer: string;
  sources: ValidatedCitation[];
  rejectedCitationIds: string[];
  status: AssistantAnswerStatus;
  suggestedFollowUps: string[];
  relatedProjects: string[];
  retrievalStrategy: ContextStrategy | "none";
  providerMetadata: {
    provider: GenerationProviderId | "guardrail" | "fast-path";
    model: string;
    failoverUsed: boolean;
    fallbackUsed: boolean;
    usage?: TokenUsage;
    latencyMs: number;
  };
  debug?: {
    intent: QueryIntent;
    scope?: string;
    language?: ResponseLanguage;
    rewrittenQuery: string;
    rewriteUsedModel: boolean;
    retrieval?: RetrievalResponse;
  };
}

export type AssistantStreamEvent =
  | {
      type: "meta";
      retrievalStrategy: ContextStrategy | "none";
      intent: QueryIntent;
    }
  | { type: "delta"; delta: string }
  | {
      type: "citations";
      sources: ValidatedCitation[];
      status: AssistantAnswerStatus;
      relatedProjects: string[];
    }
  | {
      type: "done";
      provider: GenerationProviderId | "guardrail" | "fast-path";
      model: string;
      failoverUsed: boolean;
      fallbackUsed: boolean;
      usage?: TokenUsage;
      latencyMs: number;
    }
  | { type: "error"; code: string; message: string };

function mergeSubQueryRetrievals(
  responses: RetrievalResponse[],
): RetrievalResponse {
  if (responses.length === 1) return responses[0];
  const primary = responses[0];
  const merged = new Map<string, RetrievedChunkResult>();
  for (const res of responses) {
    for (const r of res.results) {
      if (!merged.has(r.chunkId)) {
        merged.set(r.chunkId, r);
      }
    }
  }
  const results = Array.from(merged.values()).map((r, idx) => ({
    ...r,
    finalRank: idx + 1,
  }));
  return {
    ...primary,
    results,
    totalContextTokens: results.reduce((s, r) => s + r.approxTokens, 0),
    insufficientEvidence: results.length === 0,
  };
}

function deriveRelatedProjects(
  results: RetrievedChunkResult[],
  citations: ValidatedCitation[],
): string[] {
  const projects = new Set<string>();
  for (const c of citations) {
    if (c.projectOrRepo) projects.add(c.projectOrRepo);
  }
  if (projects.size === 0) {
    for (const r of results.slice(0, 3)) {
      if (r.metadata.projectOrRepo) projects.add(r.metadata.projectOrRepo);
    }
  }
  return Array.from(projects);
}

function parseStructuredOrText(rawText: string): Partial<StructuredAssistantOutput> {
  try {
    const parsed = JSON.parse(rawText) as Partial<StructuredAssistantOutput>;
    if (parsed && typeof parsed.answer === "string") {
      return parsed;
    }
  } catch {
    // Plain text response; use rawText directly.
  }
  return { answer: rawText };
}

function deriveStatus(
  intent: QueryIntent,
  retrieval: RetrievalResponse | undefined,
  parsedStatus?: AssistantAnswerStatus,
): AssistantAnswerStatus {
  if (parsedStatus) return parsedStatus;
  if (intent === "greeting") return "answered";
  if (!retrieval || retrieval.insufficientEvidence) return "insufficient";
  if (
    retrieval.answerSufficiency === "unverified" ||
    retrieval.answerSufficiency === "partial"
  ) {
    return "partial";
  }
  return "answered";
}

export class ConversationalOrchestrator {
  private readonly retriever: HybridRetriever;
  private readonly router: GenerationRouter;
  private readonly answerCache = new BoundedTtlCache<AssistantTurnResponse>({
    maxEntries: 128,
    ttlMs: 10 * 60_000,
  });

  constructor(options?: {
    retriever?: HybridRetriever;
    router?: GenerationRouter;
  }) {
    this.retriever = options?.retriever ?? new HybridRetriever();
    this.router = options?.router ?? new GenerationRouter();
  }

  private async prepareTurn(req: AssistantTurnRequest): Promise<{
    intent: QueryIntent;
    scope: QueryScope;
    language: ResponseLanguage;
    rewrittenQuery: string;
    rewriteUsedModel: boolean;
    retrieval?: RetrievalResponse;
  }> {
    const history = req.history ?? [];
    // Always determine response language from the ORIGINAL user message, never rewrittenQuery.
    const language = detectResponseLanguage(req.query, history);

    const rewrite = await rewriteQuery({
      query: req.query,
      history,
      router: this.router,
    });

    const scope = classifyQueryScope(req.query, rewrite.rewrittenQuery);

    if (rewrite.intent === "prompt_injection" || rewrite.intent === "greeting") {
      return {
        intent: rewrite.intent,
        scope,
        language,
        rewrittenQuery: rewrite.rewrittenQuery,
        rewriteUsedModel: false,
      };
    }

    const mode = req.retrievalMode ?? "hybrid";
    const strategy = req.strategy ?? "auto";
    const filters = scope.categories
      ? { categories: scope.categories }
      : undefined;

    const responses = await Promise.all(
      rewrite.subQueries.map((q) =>
        this.retriever.retrieve(q, { mode, strategy, filters }),
      ),
    );
    const retrieval = mergeSubQueryRetrievals(responses);

    return {
      intent: rewrite.intent,
      scope,
      language,
      rewrittenQuery: rewrite.rewrittenQuery,
      rewriteUsedModel: rewrite.usedModel,
      retrieval,
    };
  }

  async answer(req: AssistantTurnRequest): Promise<AssistantTurnResponse> {
    const started = performance.now();
    const history = req.history ?? [];
    const language = detectResponseLanguage(req.query, history);
    const scope = classifyQueryScope(req.query);

    const fastMatch = tryFactualFastPath(
      req.query,
      this.retriever.chunks,
      history.length > 0,
      language,
    );
    if (fastMatch) {
      sharedTelemetry.recordFastPathHit();
      const latencyMs = Math.round(performance.now() - started);
      sharedTelemetry.recordUsageAndLatency(latencyMs, 0, 0);
      return {
        answer: fastMatch.answer,
        sources: fastMatch.sources,
        rejectedCitationIds: [],
        status: "answered",
        suggestedFollowUps: fastMatch.suggestedFollowUps,
        relatedProjects: fastMatch.relatedProjects,
        retrievalStrategy: "direct_lookup",
        providerMetadata: {
          provider: "fast-path",
          model: "structured-portfolio-lookup",
          failoverUsed: false,
          fallbackUsed: false,
          latencyMs,
        },
        debug: {
          intent: "portfolio_query",
          scope: scope.name,
          language,
          rewrittenQuery: req.query,
          rewriteUsedModel: false,
        },
      };
    }

    const canUseAnswerCache =
      history.length === 0 && !req.preferredProvider && !req.structuredOutput;
    const answerCacheKey = canUseAnswerCache
      ? `${this.retriever.corpusHash}:${PROMPT_CACHE_VERSION}:${language}:${scope.name}:${req.retrievalMode ?? "hybrid"}:${req.strategy ?? "auto"}:${req.query.trim().toLowerCase()}`
      : null;

    if (answerCacheKey) {
      const cached = this.answerCache.get(answerCacheKey);
      if (cached) {
        sharedTelemetry.recordCacheHit("answer");
        return cached;
      }
      sharedTelemetry.recordCacheMiss("answer");
    }

    const prep = await this.prepareTurn(req);

    if (prep.intent === "prompt_injection") {
      const refusal =
        prep.language === "hinglish"
          ? "Main Raviraj ka AI portfolio assistant hoon aur sirf uske public projects, open-source work, aur technical background ke baare mein jawab de sakta hoon."
          : "I'm Raviraj's AI portfolio assistant and can only answer questions about his public projects, open-source work, and technical background.";
      return {
        answer: refusal,
        sources: [],
        rejectedCitationIds: [],
        status: "out_of_scope",
        suggestedFollowUps:
          prep.language === "hinglish"
            ? [
                "Raviraj ne kaunse projects banaye hain?",
                "Raviraj ke open-source contributions kya hain?",
              ]
            : [
                "What projects has Raviraj built?",
                "What are Raviraj's open-source contributions?",
              ],
        relatedProjects: [],
        retrievalStrategy: "none",
        providerMetadata: {
          provider: "guardrail",
          model: "prompt-injection-guard",
          failoverUsed: false,
          fallbackUsed: false,
          latencyMs: Math.round(performance.now() - started),
        },
        debug: {
          intent: prep.intent,
          scope: prep.scope.name,
          language: prep.language,
          rewrittenQuery: prep.rewrittenQuery,
          rewriteUsedModel: false,
        },
      };
    }

    const messages = buildAssistantMessages({
      originalQuery: req.query,
      rewrittenQuery: prep.rewrittenQuery,
      history: (req.history ?? []).map((h) => ({
        role: h.role,
        content: h.content,
        sourceIds: h.sourceIds,
      })),
      retrieval: prep.retrieval,
      isGreeting: prep.intent === "greeting",
      responseFormat: req.structuredOutput ? "json" : "text",
      language: prep.language,
      scopeNote: prep.scope.promptNote,
    });

    const gen = await this.router.generate(
      {
        messages,
        signal: req.signal,
        responseFormat: req.structuredOutput ? "json" : "text",
        fallbackContext: {
          query: prep.rewrittenQuery,
          insufficientEvidence:
            prep.retrieval?.insufficientEvidence ?? prep.intent !== "greeting",
          isGreeting: prep.intent === "greeting",
          language: prep.language,
          evidence: (prep.retrieval?.results ?? []).map((r) => ({
            sourceId: r.chunkId,
            sectionHeading: r.sectionHeading,
            content: r.content,
          })),
        },
      },
      req.preferredProvider,
    );

    const parsed = parseStructuredOrText(gen.text);
    const rawAnswer = parsed.answer ?? gen.text;
    const citationCheck = validateCitations({
      answerText: rawAnswer,
      explicitIds: parsed.citedSourceIds,
      allowedChunks: prep.retrieval?.results ?? [],
    });

    const status = deriveStatus(prep.intent, prep.retrieval, parsed.status);
    const relatedProjects =
      parsed.relatedProjects && parsed.relatedProjects.length > 0
        ? parsed.relatedProjects
        : deriveRelatedProjects(
            prep.retrieval?.results ?? [],
            citationCheck.validCitations,
          );

    const latencyMs = Math.round(performance.now() - started);
    sharedTelemetry.recordUsageAndLatency(
      latencyMs,
      gen.usage?.inputTokens ?? 0,
      gen.usage?.outputTokens ?? 0,
    );

    const response: AssistantTurnResponse = {
      answer: citationCheck.sanitizedAnswer,
      sources: citationCheck.validCitations,
      rejectedCitationIds: citationCheck.rejectedIds,
      status,
      suggestedFollowUps: parsed.suggestedFollowUps ?? [],
      relatedProjects,
      retrievalStrategy: prep.retrieval?.strategyUsed ?? "none",
      providerMetadata: {
        provider: gen.provider,
        model: gen.model,
        failoverUsed: Boolean(gen.failoverUsed),
        fallbackUsed: Boolean(gen.fallbackUsed),
        usage: gen.usage,
        latencyMs,
      },
      debug: {
        intent: prep.intent,
        scope: prep.scope.name,
        language: prep.language,
        rewrittenQuery: prep.rewrittenQuery,
        rewriteUsedModel: prep.rewriteUsedModel,
        retrieval: prep.retrieval,
      },
    };

    if (
      answerCacheKey &&
      status === "answered" &&
      !response.providerMetadata.fallbackUsed &&
      citationCheck.rejectedIds.length === 0
    ) {
      this.answerCache.set(answerCacheKey, response);
    }

    return response;
  }

  async *streamAnswer(
    req: AssistantTurnRequest,
  ): AsyncIterable<AssistantStreamEvent> {
    const started = performance.now();
    const history = req.history ?? [];
    const language = detectResponseLanguage(req.query, history);

    const fastMatch = tryFactualFastPath(
      req.query,
      this.retriever.chunks,
      history.length > 0,
      language,
    );
    if (fastMatch) {
      sharedTelemetry.recordFastPathHit();
      const latencyMs = Math.round(performance.now() - started);
      yield {
        type: "meta",
        retrievalStrategy: "direct_lookup",
        intent: "portfolio_query",
      };
      yield { type: "delta", delta: fastMatch.answer };
      yield {
        type: "citations",
        sources: fastMatch.sources,
        status: "answered",
        relatedProjects: fastMatch.relatedProjects,
      };
      yield {
        type: "done",
        provider: "fast-path",
        model: "structured-portfolio-lookup",
        failoverUsed: false,
        fallbackUsed: false,
        latencyMs,
      };
      return;
    }

    const prep = await this.prepareTurn(req);

    yield {
      type: "meta",
      retrievalStrategy: prep.retrieval?.strategyUsed ?? "none",
      intent: prep.intent,
    };

    if (prep.intent === "prompt_injection") {
      const refusal =
        prep.language === "hinglish"
          ? "Main Raviraj ka AI portfolio assistant hoon aur sirf uske public projects, open-source work, aur technical background ke baare mein jawab de sakta hoon."
          : "I'm Raviraj's AI portfolio assistant and can only answer questions about his public projects, open-source work, and technical background.";
      yield { type: "delta", delta: refusal };
      yield {
        type: "citations",
        sources: [],
        status: "out_of_scope",
        relatedProjects: [],
      };
      yield {
        type: "done",
        provider: "guardrail",
        model: "prompt-injection-guard",
        failoverUsed: false,
        fallbackUsed: false,
        latencyMs: Math.round(performance.now() - started),
      };
      return;
    }

    const messages = buildAssistantMessages({
      originalQuery: req.query,
      rewrittenQuery: prep.rewrittenQuery,
      history: (req.history ?? []).map((h) => ({
        role: h.role,
        content: h.content,
        sourceIds: h.sourceIds,
      })),
      retrieval: prep.retrieval,
      isGreeting: prep.intent === "greeting",
      responseFormat: "text",
      language: prep.language,
      scopeNote: prep.scope.promptNote,
    });

    let fullText = "";
    let usedProvider: GenerationProviderId = "local-fallback";
    let usedModel = "deterministic-evidence-fallback";
    let usage: TokenUsage | undefined;

    try {
      for await (const chunk of this.router.stream(
        {
          messages,
          signal: req.signal,
          responseFormat: "text",
          fallbackContext: {
            query: prep.rewrittenQuery,
            insufficientEvidence:
              prep.retrieval?.insufficientEvidence ?? prep.intent !== "greeting",
            isGreeting: prep.intent === "greeting",
            language: prep.language,
            evidence: (prep.retrieval?.results ?? []).map((r) => ({
              sourceId: r.chunkId,
              sectionHeading: r.sectionHeading,
              content: r.content,
            })),
          },
        },
        req.preferredProvider,
      )) {
        if (chunk.provider) usedProvider = chunk.provider;
        if (chunk.model) usedModel = chunk.model;
        if (chunk.usage) usage = chunk.usage;
        if (chunk.delta) {
          fullText += chunk.delta;
          yield { type: "delta", delta: chunk.delta };
        }
      }
    } catch (err) {
      const gErr =
        err instanceof GenerationError
          ? err
          : new GenerationError({
              message: err instanceof Error ? err.message : String(err),
              code: "UNKNOWN",
              provider: usedProvider,
              retryable: false,
            });
      yield {
        type: "error",
        code: gErr.code,
        message: gErr.publicMessage,
      };
      return;
    }

    const citationCheck = validateCitations({
      answerText: fullText,
      allowedChunks: prep.retrieval?.results ?? [],
    });

    yield {
      type: "citations",
      sources: citationCheck.validCitations,
      status: deriveStatus(prep.intent, prep.retrieval),
      relatedProjects: deriveRelatedProjects(
        prep.retrieval?.results ?? [],
        citationCheck.validCitations,
      ),
    };

    const primaryId = this.router.getOrderedProviders(req.preferredProvider)[0]?.id;
    yield {
      type: "done",
      provider: usedProvider,
      model: usedModel,
      failoverUsed:
        usedProvider !== "local-fallback" &&
        primaryId !== undefined &&
        usedProvider !== primaryId,
      fallbackUsed: usedProvider === "local-fallback",
      usage,
      latencyMs: Math.round(performance.now() - started),
    };
  }
}
