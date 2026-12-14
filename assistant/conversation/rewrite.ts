import type { GenerationRouter } from "../generation/router.ts";
import { findMentionedEntities, KNOWN_ENTITIES } from "./entities.ts";
import type { ConversationMessage } from "./history.ts";
import { classifyIntent, type QueryIntent } from "./intent.ts";
import { evaluateScope, type ScopeDecision } from "./scope-guard.ts";

export interface RewriteResult {
  originalQuery: string;
  rewrittenQuery: string;
  subQueries: string[];
  intent: QueryIntent;
  usedModel: boolean;
}

function extractOrderedEntitiesFromTurn(turn: ConversationMessage): string[] {
  const entities: string[] = [];
  const seen = new Set<string>();

  // 1. Extract PR numbers in order of appearance
  const prMatches = turn.content.match(/#\d{2,5}/g) ?? [];
  for (const pr of prMatches) {
    const key = `pr:${pr}`;
    if (!seen.has(key)) {
      seen.add(key);
      entities.push(`PR ${pr}`);
    }
  }

  // 2. Extract project/repo names in order of appearance
  const indexedHits: Array<{ idx: number; label: string }> = [];
  for (const entity of KNOWN_ENTITIES) {
    const m = entity.matchRe.exec(turn.content);
    if (m && m.index !== undefined) {
      indexedHits.push({ idx: m.index, label: entity.label });
    }
  }
  indexedHits.sort((a, b) => a.idx - b.idx);
  for (const hit of indexedHits) {
    const key = `ent:${hit.label.toLowerCase()}`;
    if (!seen.has(key)) {
      seen.add(key);
      entities.push(hit.label);
    }
  }

  // 3. Fallback to sourceIds project/PR hints if text didn't name them
  if (entities.length === 0 && turn.sourceIds) {
    for (const sid of turn.sourceIds) {
      const pr = sid.match(/pr-(\d+)/i);
      if (pr) {
        const label = `PR #${pr[1]}`;
        if (!seen.has(label)) {
          seen.add(label);
          entities.push(label);
        }
      }
    }
  }

  return entities;
}

const CODE_LINK_FOLLOWUP_RE =
  /\b(see\s+the\s+code|the\s+code|source\s+code|repo|repository|github\s+link|links?)\b/i;

function deterministicFollowupRewrite(
  query: string,
  history: ConversationMessage[],
): string | null {
  const lastAssistant = [...history]
    .reverse()
    .find((m) => m.role === "assistant");
  const lastUser = [...history].reverse().find((m) => m.role === "user");

  const entities = lastAssistant
    ? extractOrderedEntitiesFromTurn(lastAssistant)
    : [];

  if (/\bsecond\s+one\b/i.test(query) && entities.length >= 2) {
    return `${query.replace(/\bthe\s+second\s+one\b|\bsecond\s+one\b/gi, entities[1])} (about ${entities[1]})`;
  }
  if (/\bfirst\s+one\b/i.test(query) && entities.length >= 1) {
    return `${query.replace(/\bthe\s+first\s+one\b|\bfirst\s+one\b/gi, entities[0])} (about ${entities[0]})`;
  }
  if (/\blast\s+one\b/i.test(query) && entities.length >= 1) {
    const last = entities[entities.length - 1];
    return `${query.replace(/\bthe\s+last\s+one\b|\blast\s+one\b/gi, last)} (about ${last})`;
  }

  if (CODE_LINK_FOLLOWUP_RE.test(query) && entities.length >= 1) {
    const targetList = entities.slice(0, 3).join(", ");
    return `${query} — GitHub repository and PR links for ${targetList}`;
  }

  if (entities.length === 1) {
    return `${query} (referring to ${entities[0]})`;
  }

  // Fallback across recent user/assistant turns if the immediate assistant turn omitted entity names
  const recentEntities: string[] = [];
  const seenRecent = new Set<string>();
  for (let i = history.length - 1; i >= 0 && recentEntities.length < 3; i--) {
    for (const ent of extractOrderedEntitiesFromTurn(history[i])) {
      if (!seenRecent.has(ent.toLowerCase())) {
        seenRecent.add(ent.toLowerCase());
        recentEntities.push(ent);
      }
    }
  }
  if (recentEntities.length >= 1) {
    return `${query} (referring to ${recentEntities.slice(0, 2).join(", ")})`;
  }

  if (lastUser) {
    const userEntities = extractOrderedEntitiesFromTurn(lastUser);
    if (userEntities.length === 1) {
      return `${query} (referring to ${userEntities[0]})`;
    }
  }

  const recentText = history
    .slice(-2)
    .map((m) => m.content)
    .join(" ");
  if (/\b(lichess|chess\.js|daily\s+puzzle|chess\s+puzzle)\b/i.test(recentText)) {
    return `${query} (referring to portfolio daily chess puzzle)`;
  }
  if (/\b(thorfinn|mascot|sprite\s*sheet)\b/i.test(recentText)) {
    return `${query} (referring to Thorfinn mascot on portfolio)`;
  }

  return null;
}

function splitMultiIntentSubQueries(query: string): string[] {
  const matched = findMentionedEntities(query).map((e) => e.label);
  if (matched.length >= 2) {
    return [query, ...matched.slice(0, 2).map((ent) => `${query} ${ent}`)];
  }
  return [query];
}

export async function rewriteQuery(params: {
  query: string;
  history: ConversationMessage[];
  router?: GenerationRouter;
  precomputedScope?: ScopeDecision;
  consumeProviderBudget?: (
    kind: "embedding" | "rewrite" | "generation" | "retry" | "failover",
  ) => Promise<boolean>;
}): Promise<RewriteResult> {
  const { query, history, router, precomputedScope, consumeProviderBudget } = params;
  const scopeDecision = precomputedScope ?? evaluateScope(query, history);
  if (!scopeDecision.allowed) {
    return {
      originalQuery: query,
      rewrittenQuery: query,
      subQueries: [query],
      intent:
        scopeDecision.action === "redirect_injection"
          ? "prompt_injection"
          : "portfolio_query",
      usedModel: false,
    };
  }

  const effectiveQuery =
    scopeDecision.isMixed && scopeDecision.portfolioSubQuery
      ? scopeDecision.portfolioSubQuery
      : query;

  const intent = classifyIntent(effectiveQuery, history.length > 0);

  if (intent === "greeting" || intent === "prompt_injection") {
    return {
      originalQuery: query,
      rewrittenQuery: effectiveQuery,
      subQueries: [effectiveQuery],
      intent,
      usedModel: false,
    };
  }

  if (intent === "multi_intent") {
    return {
      originalQuery: query,
      rewrittenQuery: effectiveQuery,
      subQueries: splitMultiIntentSubQueries(effectiveQuery),
      intent,
      usedModel: false,
    };
  }

  if (intent === "followup") {
    const det = deterministicFollowupRewrite(effectiveQuery, history);
    if (det) {
      return {
        originalQuery: query,
        rewrittenQuery: det,
        subQueries: [det],
        intent,
        usedModel: false,
      };
    }

    // Optional model-assisted rewrite only when deterministic resolution couldn't resolve it
    if (router) {
      const hasHosted = router
        .getOrderedProviders()
        .some((p) => p.id !== "local-fallback" && p.isConfigured());
      if (hasHosted) {
        try {
          const allowed = consumeProviderBudget
            ? await consumeProviderBudget("rewrite")
            : true;
          if (!allowed) {
            return {
              originalQuery: query,
              rewrittenQuery: query,
              subQueries: [query],
              intent,
              usedModel: false,
            };
          }
          const recentText = history
            .slice(-4)
            .map((m) => `${m.role}: ${m.content}`)
            .join("\n");
          const res = await router.generate({
            messages: [
              {
                role: "system",
                content:
                  "Rewrite the follow-up question into a concise standalone portfolio search query preserving all project names, PR numbers, and technical terms. Never convert an unrelated request into a portfolio query; if the follow-up is unrelated to Raviraj's portfolio, output it unchanged. Output only the rewritten query.",
              },
              {
                role: "user",
                content: `Conversation:\n${recentText}\n\nFollow-up: ${query}`,
              },
            ],
            temperature: 0,
            maxTokens: 80,
            timeoutMs: 6000,
            // First rewrite call was already billed under "rewrite"; meter any retry/failover.
            consumeProviderBudget: consumeProviderBudget
              ? (kind) =>
                  kind === "generation"
                    ? Promise.resolve(true)
                    : consumeProviderBudget(kind)
              : undefined,
          });
          const rewritten = res.text.trim();
          if (rewritten) {
            return {
              originalQuery: query,
              rewrittenQuery: rewritten,
              subQueries: [rewritten],
              intent,
              usedModel: true,
            };
          }
        } catch {
          // Fall back gracefully to original query if rewrite fails.
        }
      }
    }
  }

  return {
    originalQuery: query,
    rewrittenQuery: query,
    subQueries: [query],
    intent,
    usedModel: false,
  };
}
