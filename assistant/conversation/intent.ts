import { detectPromptInjection } from "../generation/validation.ts";

export type QueryIntent =
  | "greeting"
  | "prompt_injection"
  | "followup"
  | "multi_intent"
  | "portfolio_query";

const GREETING_RE =
  /^(hi+|hello+|hey+|namaste|good\s+(morning|afternoon|evening)|thanks?|thank\s+you|bye+|goodbye)[!.,?\s]*$/i;

const FOLLOWUP_REFERENCE_RE =
  /\b(it|its|that|this|they|them|those|these|he|him|his|she|former|latter|first\s+one|second\s+one|third\s+one|last\s+one|more\s+about|the\s+code|source\s+code|repo|repository|github\s+link|links?|usme|uski|uske|iska|iske|woh|ye)\b/i;

const KNOWN_PROJECTS = [
  "echoid",
  "inkrush",
  "terminal chat",
  "shat",
  "anatomy",
  "answerloops",
  "oxynote",
];

export function classifyIntent(
  query: string,
  hasHistory: boolean,
): QueryIntent {
  const trimmed = query.trim();

  if (detectPromptInjection(trimmed)) {
    return "prompt_injection";
  }

  if (GREETING_RE.test(trimmed)) {
    return "greeting";
  }

  if (hasHistory && FOLLOWUP_REFERENCE_RE.test(trimmed)) {
    // Only treat as follow-up if the query doesn't already name a specific project/PR
    const lower = trimmed.toLowerCase();
    const mentionsProject =
      KNOWN_PROJECTS.some((p) => lower.includes(p)) || /#\d{2,5}/.test(lower);
    if (!mentionsProject) {
      return "followup";
    }
  }

  const lower = trimmed.toLowerCase();
  const projectHits = KNOWN_PROJECTS.filter((p) => lower.includes(p)).length;
  if (
    projectHits >= 2 ||
    /\b(compare|comparison|difference|vs|versus)\b/i.test(lower)
  ) {
    return "multi_intent";
  }

  return "portfolio_query";
}
