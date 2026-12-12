export type ResponseLanguage = "en" | "hinglish";

export interface LanguageHistoryTurn {
  role: "user" | "assistant";
  content: string;
}

const EXPLICIT_ENGLISH_RE =
  /\b(in\s+english|english\s+(?:mein|me|please|only)|reply\s+in\s+english|answer\s+in\s+english|respond\s+in\s+english|speak\s+english|switch\s+to\s+english)\b/i;

const EXPLICIT_HINGLISH_RE =
  /\b(in\s+hinglish|hinglish\s+(?:mein|me|please|only)|roman\s+(?:hindi|hinglish)|in\s+hindi|hindi\s+(?:mein|me|please)|reply\s+in\s+(?:hinglish|hindi)|answer\s+in\s+(?:hinglish|hindi)|respond\s+in\s+(?:hinglish|hindi)|switch\s+to\s+(?:hinglish|hindi)|hinglish\s+me\s+bata(?:o|na)?)\b/i;

// Unmistakable Roman-script Hinglish words that almost never appear in normal English.
const STRONG_HINGLISH_WORDS = new Set([
  "bata",
  "batao",
  "bataye",
  "bataiye",
  "batana",
  "samjhao",
  "samjha",
  "dikhao",
  "banaya",
  "banaye",
  "banao",
  "chahiye",
  "kaunsa",
  "kaunsi",
  "konsa",
  "konsi",
  "kaisa",
  "kaisi",
  "kaise",
  "kahan",
  "kyu",
  "kyun",
  "kyon",
  "kyunki",
  "isne",
  "unhone",
  "uska",
  "uski",
  "uske",
  "iska",
  "iski",
  "iske",
  "isme",
  "usme",
  "nahi",
  "nhi",
  "hain",
  "apna",
  "apni",
  "apne",
  "hota",
  "hoti",
  "hote",
  "kuch",
  "bahut",
  "thoda",
  "zyada",
  "jyada",
  "wala",
  "wali",
  "wale",
  "jisse",
  "pehle",
  "accha",
  "achha",
  "acha",
  "bhai",
  "yaar",
  "mujhe",
  "tumhe",
  "aapko",
  "kr",
  "kya",
  "kaam",
  "hai",
]);

// Supporting Roman Hinglish tokens (only counted alongside another Hinglish word).
const WEAK_HINGLISH_WORDS = new Set([
  "aur",
  "lekin",
  "magar",
  "mein",
  "karo",
  "kiya",
  "kiye",
  "karna",
  "karke",
  "sirf",
  "bas",
  "abhi",
  "yeh",
  "woh",
  "sab",
  "koi",
  "bhi",
  "tha",
  "thi",
  "ka",
  "ki",
  "ke",
  "ko",
  "ne",
  "se",
  "ya",
  "ye",
  "wo",
  "mera",
  "meri",
  "mere",
  "tera",
  "tum",
  "aap",
  "baad",
  "sakta",
  "sakti",
  "sakte",
  "hua",
  "hui",
  "raha",
  "rahi",
  "rahe",
  "de",
  "do",
  "lo",
  "le",
]);

// Common Devanagari Unicode range check.
const DEVANAGARI_RE = /[\u0900-\u097F]/;

function tokenizeLower(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s']/gu, " ")
    .split(/\s+/)
    .filter(Boolean);
}

function detectMessageLanguage(text: string): ResponseLanguage | null {
  const trimmed = text.trim();
  if (!trimmed) return null;

  if (EXPLICIT_ENGLISH_RE.test(trimmed)) return "en";
  if (EXPLICIT_HINGLISH_RE.test(trimmed)) return "hinglish";

  // If the visitor somehow typed Devanagari, still avoid forcing English if it's Hindi,
  // or keep Roman Hinglish as requested by the portfolio guidelines.
  if (DEVANAGARI_RE.test(trimmed)) return "hinglish";

  const tokens = tokenizeLower(trimmed);
  if (tokens.length === 0) return null;

  let strongHits = 0;
  let weakHits = 0;

  for (const tok of tokens) {
    if (STRONG_HINGLISH_WORDS.has(tok)) {
      strongHits++;
    } else if (WEAK_HINGLISH_WORDS.has(tok)) {
      weakHits++;
    }
  }

  // Clear Roman Hinglish: at least 1 strong marker, or 2+ weak markers alongside non-trivial length.
  if (strongHits >= 1) return "hinglish";
  if (weakHits >= 2) return "hinglish";

  // Check if message is clearly English (has common English function words / question starters).
  const hasEnglishSignal =
    /\b(what|how|why|who|where|when|which|tell|show|explain|describe|list|give|compare|about|does|did|has|have|is|are|can|could|would|should|the|and|with|from|for|his|him|her|their|your|this|that|these|those|more|details|projects?|work|stack|skills?|links?|resume|github|source|code|built|build|made)\b/i.test(
      trimmed,
    );

  if (hasEnglishSignal && strongHits === 0 && weakHits === 0) {
    return "en";
  }

  // Ambiguous short follow-up (e.g. "aur?", "link?", "2nd one", "more?", "ok")
  return null;
}

/**
 * Determines the assistant's response language strictly from the original user
 * message (never from an internally rewritten retrieval query), preserving
 * the visitor's active language across follow-up turns.
 */
export function detectResponseLanguage(
  originalQuery: string,
  history: LanguageHistoryTurn[] = [],
): ResponseLanguage {
  const current = detectMessageLanguage(originalQuery);
  if (current) return current;

  // Preserve the most recent explicit/detected user language on ambiguous follow-ups.
  for (let i = history.length - 1; i >= 0; i--) {
    const turn = history[i];
    if (turn.role !== "user") continue;
    const prev = detectMessageLanguage(turn.content);
    if (prev) return prev;
  }

  return "en";
}

/**
 * Builds an unambiguous language/script directive for hosted LLM providers.
 */
export function buildLanguageInstruction(language: ResponseLanguage): string {
  if (language === "hinglish") {
    return [
      "Response language: Roman-script Hinglish (STRICT).",
      "- Reply naturally in everyday Roman-script Hinglish using ONLY the English/Latin alphabet.",
      "- NEVER use Devanagari script (हिंदी / देवनागरी). Never auto-translate Hinglish into Devanagari.",
      "- Keep all technical terms, programming languages, frameworks, project names, identifiers, PR numbers, and repository names in English.",
      "- Avoid overly formal or textbook Hindi words (keep it natural and conversational, like 'banaya', 'use karta hai', 'kaam karta hai').",
    ].join("\n");
  }

  return [
    "Response language: English.",
    "- Reply in clear, natural English.",
    "- Do not switch to Hindi or Hinglish unless the visitor explicitly asks.",
  ].join("\n");
}
