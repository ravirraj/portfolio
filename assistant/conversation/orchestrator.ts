import { BoundedTtlCache } from "../cache/lru.ts";
import {
  formatHumanReadableCitations,
  StreamingCitationRewriter,
  validateCitations,
  type ValidatedCitation,
} from "../generation/citations.ts";
import { buildAssistantMessages } from "../generation/prompt.ts";
import { GenerationRouter } from "../generation/router.ts";
import {
  GenerationError,
  type AssistantAnswerStatus,
  type GenerationMessage,
  type GenerationProviderId,
  type GenerationRequest,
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
import type { ProviderCallKind } from "../security/rate-limit.ts";
import { sharedTelemetry } from "../security/telemetry.ts";
import { tryFactualFastPath, type FastPathMatch } from "./fast-path.ts";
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
import { evaluateScope, type ScopeDecision } from "./scope-guard.ts";

const PROMPT_CACHE_VERSION = "p9-scope-v1";

const GUARDRAIL_REFUSALS: Record<
  ResponseLanguage,
  { answer: string; followUps: string[] }
> = {
  en: {
    answer:
      "I'm Raviraj's AI portfolio assistant and can only answer questions about his public projects, open-source work, and technical background.",
    followUps: [
      "What projects has Raviraj built?",
      "What are Raviraj's open-source contributions?",
    ],
  },
  hinglish: {
    answer:
      "Main Raviraj ka AI portfolio assistant hoon aur sirf uske public projects, open-source work, aur technical background ke baare mein jawab de sakta hoon.",
    followUps: [
      "Raviraj ne kaunse projects banaye hain?",
      "Raviraj ke open-source contributions kya hain?",
    ],
  },
};

export interface AssistantTurnRequest {
  query: string;
  history?: ConversationMessage[];
  retrievalMode?: RetrievalMode;
  strategy?: ContextStrategy | "auto";
  preferredProvider?: GenerationProviderId;
  signal?: AbortSignal;
  structuredOutput?: boolean;
  /** Optional distributed upstream provider-call budget check. */
  consumeProviderBudget?: (kind: ProviderCallKind) => Promise<boolean>;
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
    scopeCategory?: string;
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

type ResolvedTurn =
  | {
      kind: "fast_path";
      language: ResponseLanguage;
      scope: QueryScope;
      match: FastPathMatch;
    }
  | {
      kind: "guardrail";
      language: ResponseLanguage;
      scope: QueryScope;
      intent: QueryIntent;
      rewrittenQuery: string;
      decision: ScopeDecision;
    }
  | {
      kind: "generate";
      language: ResponseLanguage;
      scope: QueryScope;
      scopeCategory: string;
      intent: QueryIntent;
      rewrittenQuery: string;
      rewriteUsedModel: boolean;
      retrieval?: RetrievalResponse;
      messages: GenerationMessage[];
      fallbackContext: NonNullable<GenerationRequest["fallbackContext"]>;
    };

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

function parseStructuredOrText(
  rawText: string,
): Partial<StructuredAssistantOutput> {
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
  if (retrieval.answerSufficiency === "unverified") {
    return "partial";
  }
  if (retrieval.answerSufficiency === "partial") {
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

  private async resolveTurn(
    req: AssistantTurnRequest,
    responseFormat: "text" | "json",
    language: ResponseLanguage,
    precomputedScope?: ScopeDecision,
  ): Promise<ResolvedTurn> {
    const history = req.history ?? [];
    const scopeDecision =
      precomputedScope ?? evaluateScope(req.query, history, language);

    if (!scopeDecision.allowed) {
      return {
        kind: "guardrail",
        language,
        scope: classifyQueryScope(req.query),
        intent:
          scopeDecision.action === "redirect_injection"
            ? "prompt_injection"
            : "portfolio_query",
        rewrittenQuery: req.query,
        decision: scopeDecision,
      };
    }

    const effectiveQuery =
      scopeDecision.isMixed && scopeDecision.portfolioSubQuery
        ? scopeDecision.portfolioSubQuery
        : req.query;

    if (!scopeDecision.isMixed) {
      const fastMatch = tryFactualFastPath(
        req.query,
        this.retriever.chunks,
        history.length > 0,
        language,
      );
      if (fastMatch) {
        const scope = classifyQueryScope(req.query);
        return { kind: "fast_path", language, scope, match: fastMatch };
      }
    }

    const rewrite = await rewriteQuery({
      query: effectiveQuery,
      history,
      router: this.router,
      precomputedScope: scopeDecision,
      consumeProviderBudget: req.consumeProviderBudget,
    });
    const scope = classifyQueryScope(effectiveQuery, rewrite.rewrittenQuery);

    if (rewrite.intent === "prompt_injection") {
      return {
        kind: "guardrail",
        language,
        scope,
        intent: "prompt_injection",
        rewrittenQuery: rewrite.rewrittenQuery,
        decision: scopeDecision,
      };
    }

    let retrieval: RetrievalResponse | undefined;
    if (rewrite.intent !== "greeting") {
      const mode = req.retrievalMode ?? "hybrid";
      const strategy = req.strategy ?? "auto";
      const filters =
        scope.categories || scope.projectOrRepos
          ? {
              categories: scope.categories,
              projectOrRepos: scope.projectOrRepos,
            }
          : undefined;

      const responses = await Promise.all(
        rewrite.subQueries.map((q) =>
          this.retriever.retrieve(q, {
            mode,
            strategy,
            isBroadOverview: scope.isBroadOverview,
            filters,
            consumeProviderBudget: req.consumeProviderBudget,
          }),
        ),
      );
      retrieval = mergeSubQueryRetrievals(responses);
    }

    const mixedScopeNote = scopeDecision.isMixed
      ? `${scope.promptNote ? `${scope.promptNote}\n` : ""}MIXED REQUEST: Answer ONLY the portfolio-relevant part ("${scopeDecision.portfolioSubQuery}") grounded in <evidence>, and politely redirect the unrelated part without fulfilling it.`
      : scope.promptNote;

    const messages = buildAssistantMessages({
      originalQuery: req.query,
      rewrittenQuery: rewrite.rewrittenQuery,
      history: history.map((h) => ({
        role: h.role,
        content: h.content,
        sourceIds: h.sourceIds,
      })),
      retrieval,
      isGreeting: rewrite.intent === "greeting",
      responseFormat,
      language,
      scopeNote: mixedScopeNote,
    });

    const fallbackContext: NonNullable<GenerationRequest["fallbackContext"]> = {
      query: rewrite.rewrittenQuery,
      insufficientEvidence:
        retrieval?.insufficientEvidence ?? rewrite.intent !== "greeting",
      isGreeting: rewrite.intent === "greeting",
      language,
      evidence: (retrieval?.results ?? []).map((r) => ({
        sourceId: r.chunkId,
        sectionHeading: r.sectionHeading,
        content: r.content,
      })),
    };

    return {
      kind: "generate",
      language,
      scope,
      scopeCategory: scopeDecision.category,
      intent: rewrite.intent,
      rewrittenQuery: rewrite.rewrittenQuery,
      rewriteUsedModel: rewrite.usedModel,
      retrieval,
      messages,
      fallbackContext,
    };
  }

  async answer(req: AssistantTurnRequest): Promise<AssistantTurnResponse> {
    const started = performance.now();
    const history = req.history ?? [];
    const language = detectResponseLanguage(req.query, history);
    const scopeDecision = evaluateScope(req.query, history, language);

    const canUseAnswerCache =
      scopeDecision.allowed &&
      history.length === 0 &&
      !req.preferredProvider &&
      !req.structuredOutput;
    const initialScope = canUseAnswerCache
      ? classifyQueryScope(req.query).name
      : "";
    const answerCacheKey = canUseAnswerCache
      ? `${this.retriever.corpusHash}:${PROMPT_CACHE_VERSION}:${language}:${scopeDecision.category}:${initialScope}:${req.retrievalMode ?? "hybrid"}:${req.strategy ?? "auto"}:${req.query.trim().toLowerCase()}`
      : null;

    if (answerCacheKey) {
      const cached = this.answerCache.get(answerCacheKey);
      if (cached) {
        sharedTelemetry.recordCacheHit("answer");
        return cached;
      }
      sharedTelemetry.recordCacheMiss("answer");
    }

    const turn = await this.resolveTurn(
      req,
      req.structuredOutput ? "json" : "text",
      language,
      scopeDecision,
    );

    if (turn.kind === "fast_path") {
      sharedTelemetry.recordFastPathHit();
      const latencyMs = Math.round(performance.now() - started);
      sharedTelemetry.recordUsageAndLatency(latencyMs, 0, 0);
      return {
        answer: turn.match.answer,
        sources: turn.match.sources,
        rejectedCitationIds: [],
        status: "answered",
        suggestedFollowUps: turn.match.suggestedFollowUps,
        relatedProjects: turn.match.relatedProjects,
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
          scope: turn.scope.name,
          language: turn.language,
          rewrittenQuery: req.query,
          rewriteUsedModel: false,
        },
      };
    }

    if (turn.kind === "guardrail") {
      const refusal = turn.decision.response ?? GUARDRAIL_REFUSALS[turn.language];
      const status = turn.decision.status ?? "out_of_scope";
      const latencyMs = Math.round(performance.now() - started);
      sharedTelemetry.recordUsageAndLatency(latencyMs, 0, 0);
      return {
        answer: refusal.answer,
        sources: [],
        rejectedCitationIds: [],
        status,
        suggestedFollowUps: refusal.followUps,
        relatedProjects: [],
        retrievalStrategy: "none",
        providerMetadata: {
          provider: "guardrail",
          model: `scope-guard:${turn.decision.category}`,
          failoverUsed: false,
          fallbackUsed: false,
          latencyMs,
        },
        debug: {
          intent: turn.intent,
          scope: turn.scope.name,
          scopeCategory: turn.decision.category,
          language: turn.language,
          rewrittenQuery: turn.rewrittenQuery,
          rewriteUsedModel: false,
        },
      };
    }

    const gen = await this.router.generate(
      {
        messages: turn.messages,
        signal: req.signal,
        responseFormat: req.structuredOutput ? "json" : "text",
        consumeProviderBudget: req.consumeProviderBudget,
        fallbackContext: turn.fallbackContext,
      },
      req.preferredProvider,
    );

    const parsed = parseStructuredOrText(gen.text);
    const rawAnswer = parsed.answer ?? gen.text;
    const citationCheck = validateCitations({
      answerText: rawAnswer,
      explicitIds: parsed.citedSourceIds,
      allowedChunks: turn.retrieval?.results ?? [],
    });

    const status = deriveStatus(turn.intent, turn.retrieval, parsed.status);
    const relatedProjects =
      parsed.relatedProjects && parsed.relatedProjects.length > 0
        ? parsed.relatedProjects
        : deriveRelatedProjects(
            turn.retrieval?.results ?? [],
            citationCheck.validCitations,
          );

    const latencyMs = Math.round(performance.now() - started);
    sharedTelemetry.recordUsageAndLatency(
      latencyMs,
      gen.usage?.inputTokens ?? 0,
      gen.usage?.outputTokens ?? 0,
    );

    const response: AssistantTurnResponse = {
      answer: formatHumanReadableCitations(
        citationCheck.sanitizedAnswer,
        citationCheck.validCitations,
      ).trim(),
      sources: citationCheck.validCitations,
      rejectedCitationIds: citationCheck.rejectedIds,
      status,
      suggestedFollowUps: parsed.suggestedFollowUps ?? [],
      relatedProjects,
      retrievalStrategy: turn.retrieval?.strategyUsed ?? "none",
      providerMetadata: {
        provider: gen.provider,
        model: gen.model,
        failoverUsed: Boolean(gen.failoverUsed),
        fallbackUsed: Boolean(gen.fallbackUsed),
        usage: gen.usage,
        latencyMs,
      },
      debug: {
        intent: turn.intent,
        scope: turn.scope.name,
        scopeCategory: turn.scopeCategory,
        language: turn.language,
        rewrittenQuery: turn.rewrittenQuery,
        rewriteUsedModel: turn.rewriteUsedModel,
        retrieval: turn.retrieval,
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
    const turn = await this.resolveTurn(req, "text", language);

    if (turn.kind === "fast_path") {
      sharedTelemetry.recordFastPathHit();
      yield {
        type: "meta",
        retrievalStrategy: "direct_lookup",
        intent: "portfolio_query",
      };
      yield { type: "delta", delta: turn.match.answer };
      yield {
        type: "citations",
        sources: turn.match.sources,
        status: "answered",
        relatedProjects: turn.match.relatedProjects,
      };
      yield {
        type: "done",
        provider: "fast-path",
        model: "structured-portfolio-lookup",
        failoverUsed: false,
        fallbackUsed: false,
        latencyMs: Math.round(performance.now() - started),
      };
      return;
    }

    yield {
      type: "meta",
      retrievalStrategy:
        turn.kind === "generate" ? (turn.retrieval?.strategyUsed ?? "none") : "none",
      intent: turn.intent,
    };

    if (turn.kind === "guardrail") {
      const refusal = turn.decision.response ?? GUARDRAIL_REFUSALS[turn.language];
      const status = turn.decision.status ?? "out_of_scope";
      const latencyMs = Math.round(performance.now() - started);
      sharedTelemetry.recordUsageAndLatency(latencyMs, 0, 0);
      yield { type: "delta", delta: refusal.answer };
      yield {
        type: "citations",
        sources: [],
        status,
        relatedProjects: [],
      };
      yield {
        type: "done",
        provider: "guardrail",
        model: `scope-guard:${turn.decision.category}`,
        failoverUsed: false,
        fallbackUsed: false,
        latencyMs,
      };
      return;
    }

    let fullText = "";
    let usedProvider: GenerationProviderId = "local-fallback";
    let usedModel = "deterministic-evidence-fallback";
    let usage: TokenUsage | undefined;
    const streamRewriter = new StreamingCitationRewriter(
      turn.retrieval?.results ?? [],
    );

    try {
      for await (const chunk of this.router.stream(
        {
          messages: turn.messages,
          signal: req.signal,
          responseFormat: "text",
          consumeProviderBudget: req.consumeProviderBudget,
          fallbackContext: turn.fallbackContext,
        },
        req.preferredProvider,
      )) {
        if (chunk.provider) usedProvider = chunk.provider;
        if (chunk.model) usedModel = chunk.model;
        if (chunk.usage) usage = chunk.usage;
        if (chunk.delta) {
          fullText += chunk.delta;
          const cleanDelta = streamRewriter.push(chunk.delta);
          if (cleanDelta) {
            yield { type: "delta", delta: cleanDelta };
          }
        }
      }
      const tail = streamRewriter.flush();
      if (tail) {
        yield { type: "delta", delta: tail };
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
      allowedChunks: turn.retrieval?.results ?? [],
    });

    yield {
      type: "citations",
      sources: citationCheck.validCitations,
      status: deriveStatus(turn.intent, turn.retrieval),
      relatedProjects: deriveRelatedProjects(
        turn.retrieval?.results ?? [],
        citationCheck.validCitations,
      ),
    };

    const primaryId = this.router.getOrderedProviders(req.preferredProvider)[0]
      ?.id;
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
