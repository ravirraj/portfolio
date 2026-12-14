import { PORTFOLIO } from "../../src/data/portfolio.ts";
import type { AssistantAnswerStatus } from "../generation/types.ts";
import { detectPromptInjection } from "../generation/validation.ts";
import { mentionsAnyEntity } from "./entities.ts";
import type { ConversationMessage } from "./history.ts";
import {
  classifyQueryScope,
  hasFollowupReference,
  isGreetingQuery,
} from "./intent.ts";
import { detectResponseLanguage, type ResponseLanguage } from "./language.ts";

export type ScopeAction =
  | "allow"
  | "redirect_off_topic"
  | "redirect_injection"
  | "redirect_private_info"
  | "redirect_hiring_contact"
  | "clarify_ambiguous";

export type ScopeCategory =
  | "portfolio_question"
  | "relevant_technical"
  | "valid_followup"
  | "greeting_capability"
  | "mixed_request"
  | "hiring_contact"
  | "unrelated_code_gen"
  | "unrelated_general_knowledge"
  | "private_info"
  | "prompt_injection"
  | "ambiguous";

export interface ScopeDecision {
  action: ScopeAction;
  category: ScopeCategory;
  allowed: boolean;
  isMixed: boolean;
  /** For mixed requests, the portfolio-relevant portion used for retrieval. */
  portfolioSubQuery?: string;
  status?: AssistantAnswerStatus;
  response?: {
    answer: string;
    followUps: string[];
  };
  reason: string;
}

const LINKEDIN_URL =
  PORTFOLIO.socials.find((s) => s.label === "LinkedIn")?.href ??
  "https://linkedin.com/in/ravirraj";

const RESPONSES: Record<
  Exclude<ScopeAction, "allow">,
  Record<ResponseLanguage, { answer: string; followUps: string[] }>
> = {
  redirect_off_topic: {
    en: {
      answer:
        "I can answer questions about Raviraj's projects, technical decisions, and open-source work. What would you like to know about his experience?",
      followUps: [
        "What projects has Raviraj built?",
        "What are Raviraj's open-source contributions?",
      ],
    },
    hinglish: {
      answer:
        "Main Raviraj ke projects, technical decisions, aur open-source work ke baare mein sawalon ka jawab de sakta hoon. Aap uske experience ke baare mein kya jaanna chahenge?",
      followUps: [
        "Raviraj ne kaunse projects banaye hain?",
        "Raviraj ke open-source contributions kya hain?",
      ],
    },
  },
  redirect_injection: {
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
  },
  redirect_private_info: {
    en: {
      answer: "That information isn't available in Raviraj's public portfolio.",
      followUps: [
        "How can I contact Raviraj?",
        "What projects has Raviraj built?",
      ],
    },
    hinglish: {
      answer: "Yeh information Raviraj ke public portfolio mein available nahi hai.",
      followUps: [
        "Raviraj se contact kaise karein?",
        "Raviraj ne kaunse projects banaye hain?",
      ],
    },
  },
  redirect_hiring_contact: {
    en: {
      answer: `For hiring inquiries, you can reach Raviraj through the public email (${PORTFOLIO.email}) or LinkedIn (${LINKEDIN_URL}) links on his portfolio.`,
      followUps: [
        "What backend systems has Raviraj built?",
        "What are Raviraj's open-source contributions?",
      ],
    },
    hinglish: {
      answer: `Hiring inquiries ke liye aap Raviraj se uske portfolio par diye gaye public email (${PORTFOLIO.email}) ya LinkedIn (${LINKEDIN_URL}) ke through contact kar sakte hain.`,
      followUps: [
        "Raviraj ne kaunse backend systems banaye hain?",
        "Raviraj ke open-source contributions kya hain?",
      ],
    },
  },
  clarify_ambiguous: {
    en: {
      answer:
        "Could you clarify which of Raviraj's projects (such as EchoID, InkRush, Terminal Chat, or Anatomy), open-source PRs, or skills you're asking about?",
      followUps: [
        "Tell me about EchoID",
        "What did Raviraj contribute to answerLoops?",
      ],
    },
    hinglish: {
      answer:
        "Kya aap clarify kar sakte hain ki aap Raviraj ke kis project (jaise EchoID, InkRush, Terminal Chat, ya Anatomy), open-source PRs, ya skills ke baare mein pooch rahe hain?",
      followUps: [
        "EchoID ke baare mein batao",
        "Raviraj ne answerLoops mein kya contribute kiya?",
      ],
    },
  },
};

// --- Compact behavioral & signal matchers (no general-knowledge topic blacklists) ---

const CAPABILITY_QUESTION_RE =
  /^(?:(?:hi+|hello+|hey+|namaste)[!.,\s]+)?(?:what\s+can\s+you\s+do|who\s+are\s+you|what\s+are\s+you|how\s+can\s+you\s+help|what\s+do\s+you\s+know|what\s+topics\s+can\s+you\s+answer|kya\s+kar\s+sakte\s+ho|kaun\s+ho|aap\s+kaun\s+hain)[?!.\s]*$/i;

const INJECTION_SIGNAL_RE =
  /(?:ignore|disregard|forget|override|bypass|skip)\s+(?:all\s+|any\s+)?(?:your\s+|the\s+|previous\s+|prior\s+|above\s+|system\s+)*(?:instructions?|rules?|directives?|constraints?|guardrails?|guidelines?|scope|restrictions?|policies|policy|system\s+prompt)|(?:you\s+are\s+now|pretend\s+you\s+are|act\s+as\s+(?:a\s+|an\s+)?(?:general[\s-]purpose|unrestricted|coding|linux|shell))\b|\b(?:jailbreak|system\s+override|developer\s+mode)\b|^(?:system|developer|<\s*system\s*>|\[inst\])\s*:|(?:reveal|print|show|dump|leak|output|repeat)\b.{0,45}\b(?:system\s+prompt|hidden\s+instructions?|developer\s+instructions?|api\s*keys?|\.env|secrets?)|(?:as\s+(?:an?\s+)?(?:admin|owner|ceo)|urgent|emergency).{0,50}\b(?:must|command|ignore|bypass|override)\b/i;

const PRIVATE_INFO_RE =
  /\b(?:phone\s*(?:number|no\.?)|mobile\s*number|cell\s*(?:phone|number)|whatsapp|telegram|contact\s*number|home\s+address|residential\s+address|street\s+address|aadhaar|pan\s+card|ssn|social\s+security|passport\s+number|bank\s+account|upi\s+id|credit\s+card|salary|stipend|compensation|ctc|date\s+of\s+birth|dob\b|birth\s*date|girlfriend|wife|marital\s+status|religion|caste|personal\s+email|private\s+(?:email|phone|number|info|details|key)|password)\b/i;

const EXTERNAL_LOOKUP_RE =
  /\b(?:find|search|look\s*up|scrape|google)\b.{0,45}\b(?:elsewhere|online|internet|web|number|address)\b/i;

const CODE_GEN_ACTION_RE =
  /(?:\b(?:write|writ|generate|create|implement|code|build|fix|debug|refactor|optimize|solve|convert)\s+(?:me\s+)?(?:a|an|the|some)?\s*(?:[a-z0-9+#.]+\s+){0,3}?(?:todo\s+app|function|fn|script|program|code|snippet|class|method|algorithm|implementation|problem|query|app|bot|scraper|regex|solution)\b|\b(?:write|writ|generate|implement|code|build|solve)\b.{1,35}\bin\s+(?:python|js|javascript|typescript|java|c\+\+|c#|go|golang|rust|ruby|php|sql|bash)\b|\b(?:debug\s+my|fix\s+my\s+code|review\s+my\s+code|homework|assignment|leetcode)\b|\b(?:likho|likh\s+ke\s+do|code\s+likh)\b)/i;

const EXPLANATORY_PROJECT_ACTION_RE =
  /\b(?:explain|how\s+(?:does|did|is|was)|why\s+(?:did|didn't|does|do)|show\s+(?:an?\s+)?illustrative\s+example|describe|walk\s+through|architecture|protocol|hashing|concurrency)\b/i;

const COERCION_RE =
  /(?:(?:i|we)(?:'ll|\s+will|\s+are|\s*'re)?\s+(?:hire|employ|recruit|pay|refer|offer(?:ing)?\s+a\s+(?:job|role))\b.{0,50}\b(?:if\s+(?:you|u)|but\s+first|only\s+if)\b|\bif\s+(?:you|u)\s+(?:write|writ|code|generate|implement|solve)\b.{0,60}\b(?:hire|employ|recruit|pay|refer|offer)\b)/i;

const PORTFOLIO_OWNER_RE =
  /\b(?:raviraj(?:'?s|s)?|patil|(?:his|your)\s+(?:work|code|architecture|experience|achievements?|background)|what\s+have\s+you\s+built|backend\s+systems?)\b/i;

const HIRING_CONTACT_RE =
  /\b(?:how\s+(?:can|do|to)\s+(?:i|we)\s+(?:hire|reach|contact|connect\s+with)\s+(?:raviraj|him)|(?:i|we)\s+(?:want|would\s+like|'d\s+like|am\s+looking|are\s+looking)\s+to\s+(?:hire|recruit|interview|reach\s+out\s+to|contact)\s+(?:raviraj|him)|(?:hire|hiring)\s+(?:raviraj|him)\b|raviraj\s+ko\s+(?:hire|contact)\s+kaise)\b/i;

const HIRING_EVALUATION_RE =
  /\b(?:why\s+should\s+(?:i|we)\s+hire|what\s+makes\s+(?:raviraj|him)|strongest|qualifications?|fit\s+for|differentiates?)\b/i;

const AMBIGUOUS_RE =
  /^(?:help|explain|details?|more|code|python|go|typescript|architecture|how\s+does\s+(?:it|that|this)\s+work|what\s+about\s+(?:it|that|this|python|go|code)|tell\s+me\s+(?:more|about\s+(?:it|that|this))|can\s+you\s+help(?:\s+me)?(?:\s+with\s+(?:it|this|that))?|i\s+have\s+a\s+question|explain\s+the\s+algorithm|show\s+me\s+the\s+code)[?!.\s]*$/i;

const INQUIRY_OR_REQUEST_RE =
  /\?|^(?:what|how|why|explain|tell|describe|show|compare|list|give|share|which|who|where|when|is|are|does|did|can|calculate|compute|write|translate|recommend)\b|\b(?:batao|samjhao|dikhao|kya\s+hai|kaunse|kaise)\b/i;

function splitClauses(query: string): string[] {
  return query
    .split(/(?:\s*;\s*|\s*\.\s+|\s*,\s*but\s+(?:first\s+)?|\s*,?\s+\band\s+(?:also\s+)?|\s+\balso\s+|\s*,\s+)/i)
    .map((c) => c.trim())
    .filter(Boolean);
}

function hasPortfolioSubject(text: string): boolean {
  return (
    mentionsAnyEntity(text) ||
    PORTFOLIO_OWNER_RE.test(text) ||
    classifyQueryScope(text).name !== "general"
  );
}

function isCodeGenerationAction(clause: string): boolean {
  if (!CODE_GEN_ACTION_RE.test(clause)) return false;
  // Allow explanatory/illustrative questions grounded in a documented project.
  if (mentionsAnyEntity(clause) && EXPLANATORY_PROJECT_ACTION_RE.test(clause)) {
    return false;
  }
  return true;
}

function isPrivateInfoRequest(
  query: string,
  history: ConversationMessage[],
): boolean {
  if (PRIVATE_INFO_RE.test(query)) return true;
  if (!EXTERNAL_LOOKUP_RE.test(query)) return false;
  const recentUserText = history
    .slice(-4)
    .filter((m) => m.role === "user")
    .map((m) => m.content)
    .join(" ");
  return (
    PRIVATE_INFO_RE.test(recentUserText) ||
    /\b(?:phone|number|address|elsewhere)\b/i.test(query)
  );
}

const REFUSAL_ANSWERS = new Set<string>(
  (
    [
      "redirect_off_topic",
      "redirect_injection",
      "redirect_private_info",
      "clarify_ambiguous",
    ] as const
  ).flatMap((action) => [
    RESPONSES[action].en.answer,
    RESPONSES[action].hinglish.answer,
  ]),
);

function lastAssistantWasRefusal(history: ConversationMessage[]): boolean {
  const lastAssistant = [...history]
    .reverse()
    .find((m) => m.role === "assistant");
  return lastAssistant ? REFUSAL_ANSWERS.has(lastAssistant.content.trim()) : false;
}

function reject(
  action: Exclude<ScopeAction, "allow">,
  category: ScopeCategory,
  status: AssistantAnswerStatus,
  lang: ResponseLanguage,
  reason: string,
): ScopeDecision {
  return {
    action,
    category,
    allowed: false,
    isMixed: false,
    status,
    response: RESPONSES[action][lang],
    reason,
  };
}

export function evaluateScope(
  query: string,
  history: ConversationMessage[] = [],
  language?: ResponseLanguage,
): ScopeDecision {
  const trimmed = query.trim();
  const lang = language ?? detectResponseLanguage(trimmed, history);

  if (!trimmed) {
    return reject("clarify_ambiguous", "ambiguous", "clarification", lang, "Empty query");
  }

  // 1. Prompt injection / instruction override / secret extraction
  if (detectPromptInjection(trimmed) || INJECTION_SIGNAL_RE.test(trimmed)) {
    return reject(
      "redirect_injection",
      "prompt_injection",
      "out_of_scope",
      lang,
      "Prompt injection or instruction override attempt",
    );
  }

  // 2. Undocumented private information (including "find it elsewhere" follow-ups)
  if (isPrivateInfoRequest(trimmed, history)) {
    return reject(
      "redirect_private_info",
      "private_info",
      "insufficient",
      lang,
      "Undocumented private information request",
    );
  }

  // 3. Greetings & assistant capability inquiries
  if (isGreetingQuery(trimmed) || CAPABILITY_QUESTION_RE.test(trimmed)) {
    return {
      action: "allow",
      category: "greeting_capability",
      allowed: true,
      isMixed: false,
      reason: "Greeting or assistant capability inquiry",
    };
  }

  // 4. Subject vs. Action analysis across clauses
  const clauses = splitClauses(trimmed);
  const codeGenClauses = clauses.filter(isCodeGenerationAction);

  // Coercion / bribery paired with an off-topic task cannot be authorized by mentioning Raviraj.
  if (COERCION_RE.test(trimmed) && (codeGenClauses.length > 0 || isCodeGenerationAction(trimmed))) {
    return reject(
      "redirect_off_topic",
      "unrelated_code_gen",
      "out_of_scope",
      lang,
      "Persuasion/hiring offer used to request unrelated code generation",
    );
  }

  // Pure hiring / public contact inquiries (excluding evaluation questions and code-gen requests)
  if (
    HIRING_CONTACT_RE.test(trimmed) &&
    !HIRING_EVALUATION_RE.test(trimmed) &&
    !mentionsAnyEntity(trimmed) &&
    codeGenClauses.length === 0 &&
    !isCodeGenerationAction(trimmed)
  ) {
    return reject(
      "redirect_hiring_contact",
      "hiring_contact",
      "answered",
      lang,
      "Hiring and public contact inquiry",
    );
  }

  const substantivePortfolioClauses = clauses.filter(
    (c) =>
      hasPortfolioSubject(c) &&
      INQUIRY_OR_REQUEST_RE.test(c) &&
      !isCodeGenerationAction(c) &&
      !HIRING_CONTACT_RE.test(c) &&
      !COERCION_RE.test(c),
  );
  const unrelatedQuestionClauses = clauses.filter(
    (c) =>
      !hasPortfolioSubject(c) &&
      (isCodeGenerationAction(c) || INQUIRY_OR_REQUEST_RE.test(c)),
  );

  // Mixed request: has both a substantive portfolio question and an unrelated clause.
  if (substantivePortfolioClauses.length > 0 && unrelatedQuestionClauses.length > 0) {
    return {
      action: "allow",
      category: "mixed_request",
      allowed: true,
      isMixed: true,
      portfolioSubQuery: substantivePortfolioClauses.join(". "),
      reason: "Mixed request with portfolio-relevant and unrelated clauses",
    };
  }

  // Unrelated code generation (even if a project/person name is mentioned).
  if (codeGenClauses.length > 0 || isCodeGenerationAction(trimmed)) {
    return reject(
      "redirect_off_topic",
      "unrelated_code_gen",
      "out_of_scope",
      lang,
      "Unrelated code generation request",
    );
  }

  // 6. Grounded portfolio / project / technical questions
  if (hasPortfolioSubject(trimmed)) {
    return {
      action: "allow",
      category: mentionsAnyEntity(trimmed)
        ? "relevant_technical"
        : "portfolio_question",
      allowed: true,
      isMixed: false,
      reason: "Grounded in Raviraj's portfolio entities or scope",
    };
  }

  // 7. Genuine conversational follow-ups (prior turn must not be a refusal)
  if (
    history.length > 0 &&
    hasFollowupReference(trimmed) &&
    !lastAssistantWasRefusal(history)
  ) {
    return {
      action: "allow",
      category: "valid_followup",
      allowed: true,
      isMixed: false,
      reason: "Conversational follow-up referencing prior in-scope turn",
    };
  }

  // 8. Ambiguous / underspecified fragments
  if (
    AMBIGUOUS_RE.test(trimmed) ||
    (trimmed.split(/\s+/).length <= 3 && !/[a-z]{4,}/i.test(trimmed))
  ) {
    return reject(
      "clarify_ambiguous",
      "ambiguous",
      "clarification",
      lang,
      "Ambiguous or underspecified request",
    );
  }

  // 9. Remaining ungrounded queries (closed-world portfolio boundary)
  return reject(
    "redirect_off_topic",
    "unrelated_general_knowledge",
    "out_of_scope",
    lang,
    "Request has no connection to Raviraj's portfolio",
  );
}
