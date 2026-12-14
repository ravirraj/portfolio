import { detectPromptInjection } from "../generation/validation.ts";
import type { DocumentCategory } from "../ingestion/schema.ts";
import {
  findMentionedEntities,
  mentionsAnyEntity,
  mentionsContribution,
  mentionsPersonalProject,
} from "./entities.ts";

export type QueryIntent =
  | "greeting"
  | "prompt_injection"
  | "followup"
  | "multi_intent"
  | "portfolio_query";

export type QueryScopeName =
  | "personal_projects"
  | "open_source"
  | "portfolio_meta"
  | "experience_combined"
  | "skills"
  | "education"
  | "profile"
  | "general";

export interface QueryScope {
  name: QueryScopeName;
  categories?: DocumentCategory[];
  projectOrRepos?: string[];
  /** Hint passed directly to retrieval so context selection skips duplicate query regexes. */
  isBroadOverview?: boolean;
  /** Hint for generation prompt to keep separation clear. */
  promptNote?: string;
}

const GREETING_RE =
  /^(hi+|hello+|hey+|namaste|good\s+(morning|afternoon|evening)|thanks?|thank\s+you|bye+|goodbye)[!.,?\s]*$/i;

const FOLLOWUP_REFERENCE_RE =
  /\b(it|its|that|this|they|them|those|these|he|him|his|she|former|latter|first\s+one|second\s+one|third\s+one|last\s+one|more\s+about|the\s+code|source\s+code|repo|repository|github\s+link|links?|limitations?|trade[\s-]?offs?|drawbacks?|benchmarks?|latency|how\s+fast|why\s+(?:go|typescript|sqlite|that|this)|what\s+about|tell\s+me\s+more|more\s+details?|what\s+happens\s+if|explain\s+(?:it|that|this)\s+(?:more\s+)?simply|simpler|usme|uski|uske|iska|iske|iski|woh|ye)\b/i;

export function isGreetingQuery(text: string): boolean {
  return GREETING_RE.test(text.trim());
}

export function hasFollowupReference(text: string): boolean {
  return FOLLOWUP_REFERENCE_RE.test(text.trim());
}

const PORTFOLIO_META_RE =
  /\b(portfolio\s+(?:site|website|app|repo|architecture|implementation|design|build|stack)|this\s+(?:site|website|portfolio|page|app)|how\s+(?:is|was)\s+(?:this|the)\s+(?:site|website|portfolio)|mascot|thorfinn|sprite\s*sheet|chess\s*(?:puzzle|board|section)|lichess|daily\s+puzzle)\b/i;

const ASKS_PERSONAL_PROJECTS_RE =
  /\b(personal\s+projects?|featured\s+projects?|side\s+projects?|his\s+projects?|projects?\b|what\s+(?:has|did)\s+(?:he|raviraj)\s+(?:build|built|make|made|create|created)|what\s+have\s+you\s+built|kya\s+(?:banaya|build\s+kiya)|projects?\s+(?:batao|dikhao|kaunse|konse)|apne\s+projects?)\b/i;

const ASKS_OPEN_SOURCE_RE =
  /\b(open[\s-]?source|oss\b|contributions?|contributed|pull\s+requests?|\bprs?\b|merged\s+pr|answerloops|oxynote)\b/i;

const ASKS_COMBINED_EXPERIENCE_RE =
  /\b(overall\s+experience|engineering\s+experience|production[\s-]?oriented|all\s+(?:his|raviraj'?s)\s+work|everything\s+(?:he|raviraj)\s+(?:has\s+)?(?:built|done|shipped|worked\s+on)|tell\s+me\s+about\s+his\s+(?:work|experience)|background\s+and\s+(?:projects|experience)|summary\s+of\s+(?:his|raviraj'?s)\s+(?:work|experience)|pura\s+experience|overall\s+kaam)\b/i;

const ASKS_SKILLS_RE =
  /\b(tech\s*stack|technical\s+stack|stack\b|languages?|frameworks?|tools?|databases?|what\s+technologies|(?<!production[\s-]?oriented\s+engineering\s+)skills?)\b/i;

const ASKS_EDUCATION_RE =
  /\b(education|college|university|degree|sppu|sgpa|cgpa|gpa|graduat(?:e|ion)|study|studying|school|techfest|leadership|padhai)\b/i;

const ASKS_PROFILE_RE =
  /\b(who\s+is\s+raviraj|about\s+raviraj|bio\b|location|where\s+is\s+(?:he|raviraj)|availability|available\s+for|internship|contact|email|linkedin|github\s+profile|kaun\s+hai)\b/i;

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
    if (!mentionsAnyEntity(trimmed) && !/#\d{2,5}/.test(trimmed)) {
      return "followup";
    }
  }

  const lower = trimmed.toLowerCase();
  const projectHits = findMentionedEntities(trimmed).length;
  if (
    projectHits >= 2 ||
    /\b(compare|comparison|difference|vs|versus)\b/i.test(lower)
  ) {
    return "multi_intent";
  }

  return "portfolio_query";
}

/**
 * Classifies the retrieval category scope from the visitor's original query
 * so unrelated categories (e.g., portfolio site implementation or open-source
 * PRs) do not leak into personal project overviews or vice versa.
 */
export function classifyQueryScope(
  originalQuery: string,
  rewrittenQuery?: string,
): QueryScope {
  const orig = originalQuery.trim();
  const combined = `${orig} ${rewrittenQuery ?? ""}`.trim();

  const hasPersonalProject = mentionsPersonalProject(combined);
  const hasOss = mentionsContribution(combined);
  const mentionsPortfolioMeta = PORTFOLIO_META_RE.test(combined);

  const asksProjects = ASKS_PERSONAL_PROJECTS_RE.test(orig);
  const asksOss = ASKS_OPEN_SOURCE_RE.test(orig);
  const asksCombined = ASKS_COMBINED_EXPERIENCE_RE.test(orig);
  const asksSkills = ASKS_SKILLS_RE.test(orig);
  const asksEducation = ASKS_EDUCATION_RE.test(orig);
  const asksProfile = ASKS_PROFILE_RE.test(orig);

  // Explicit portfolio-site implementation questions (mascot, chess, Next.js setup, etc.)
  if (mentionsPortfolioMeta && !hasPersonalProject && !hasOss) {
    return {
      name: "portfolio_meta",
      categories: ["portfolio", "decision"],
      isBroadOverview: false,
      promptNote:
        "Focus on the portfolio website implementation details (architecture, chess puzzle, mascot, or design decisions). Do not dump unrelated project lists.",
    };
  }

  // Explicitly asking for both personal projects AND open-source / overall engineering experience
  if (
    asksCombined ||
    (asksProjects && asksOss) ||
    (hasPersonalProject && hasOss)
  ) {
    const cats: DocumentCategory[] = [
      "project",
      "contribution",
      "experience",
      "profile",
      "skills",
    ];
    if (mentionsPortfolioMeta) cats.push("portfolio", "decision");
    return {
      name: "experience_combined",
      categories: cats,
      isBroadOverview: true,
      promptNote:
        "Separate **Personal Projects** and **Open-Source Contributions** into two clearly distinct sections. Do not mix them in one list or table.",
    };
  }

  // Open-source contribution questions
  if ((asksOss || hasOss) && !hasPersonalProject) {
    const ossEntities = findMentionedEntities(combined)
      .filter((e) => e.kind === "contribution")
      .map((e) => e.label);
    const singleOss =
      ossEntities.length === 1 && !/\ball\b/i.test(orig);
    return {
      name: "open_source",
      categories: ["contribution"],
      projectOrRepos: singleOss ? ossEntities : undefined,
      isBroadOverview: !/#\d{2,5}/.test(orig),
      promptNote:
        "Focus strictly on Raviraj's documented open-source contributions (repositories and merged PRs). Do not mix in personal projects or the portfolio site.",
    };
  }

  // Personal / featured projects questions (strictly excludes portfolio site, OSS PRs, chess, mascot)
  if (
    (asksProjects || hasPersonalProject) &&
    !asksOss &&
    !hasOss &&
    !mentionsPortfolioMeta
  ) {
    const mentionedProjects = findMentionedEntities(combined)
      .filter((e) => e.kind === "project")
      .map((e) => e.label);
    const asksCompare = /\b(compare|comparison|difference|differ|vs|versus)\b/i.test(
      orig,
    );
    const hasSpecificSubset =
      mentionedProjects.length >= 1 &&
      !/\b(all|featured|personal\s+projects?|other\s+projects?)\b/i.test(orig) &&
      (mentionedProjects.length === 1 || asksCompare || mentionedProjects.length >= 2);
    return {
      name: "personal_projects",
      categories: ["project"],
      projectOrRepos: hasSpecificSubset ? mentionedProjects : undefined,
      isBroadOverview: mentionedProjects.length !== 1 || /\ball\b/i.test(orig),
      promptNote:
        "Focus strictly on Raviraj's featured personal projects (EchoID, InkRush, Terminal Chat, Anatomy). Do NOT include the portfolio website, answerLoops, Oxynote, the chess puzzle, or the Thorfinn mascot.",
    };
  }

  // Education / leadership questions
  if (asksEducation && !asksProjects && !asksOss) {
    return {
      name: "education",
      categories: ["education", "profile"],
      promptNote:
        "Focus on Raviraj's education, degree, college, SGPA, graduation timeline, and leadership.",
    };
  }

  // Skills / tech stack questions (avoid hijacking "production-oriented engineering skills" evidence queries)
  if (
    asksSkills &&
    !asksProjects &&
    !asksOss &&
    !/\b(production[\s-]?oriented|demonstrates?|evidence)\b/i.test(orig)
  ) {
    return {
      name: "skills",
      categories: ["skills", "project", "contribution"],
      promptNote:
        "Summarize Raviraj's documented technical stack concisely, grouped by area.",
    };
  }

  // Profile / bio / contact questions
  if (asksProfile && !asksProjects && !asksOss) {
    return {
      name: "profile",
      categories: ["profile", "education", "skills"],
    };
  }

  // General / cross-cutting fallback — still exclude portfolio meta unless asked
  return {
    name: "general",
    categories: undefined,
  };
}
