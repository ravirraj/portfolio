const STOP_WORDS = new Set([
  "a",
  "an",
  "the",
  "is",
  "are",
  "was",
  "were",
  "be",
  "been",
  "being",
  "am",
  "do",
  "does",
  "did",
  "has",
  "have",
  "had",
  "will",
  "would",
  "could",
  "should",
  "may",
  "might",
  "can",
  "to",
  "of",
  "in",
  "on",
  "at",
  "by",
  "for",
  "with",
  "from",
  "as",
  "into",
  "about",
  "or",
  "and",
  "but",
  "if",
  "then",
  "than",
  "so",
  "it",
  "its",
  "this",
  "that",
  "these",
  "those",
  "he",
  "his",
  "him",
  "she",
  "her",
  "they",
  "them",
  "their",
  "i",
  "me",
  "my",
  "you",
  "your",
  "we",
  "our",
  "what",
  "which",
  "who",
  "whom",
  "where",
  "when",
  "why",
  "how",
  "between",
  "through",
  "during",
  "before",
  "after",
  "above",
  "below",
  "all",
  "any",
  "both",
  "each",
  "more",
  "most",
  "other",
  "some",
  "such",
  "only",
  "same",
  "too",
  "very",
  "just",
  "now",
  "tell",
  "explain",
  "describe",
  "summarize",
  "list",
  "show",
  "give",
  "write",
]);

const SPECIAL_TECH_TOKENS = new Set([
  "c",
  "c++",
  "c#",
  "go",
  ".net",
  "node.js",
  "next.js",
  "react",
]);

/**
 * Technical-identifier-preserving tokenizer:
 * - Preserves C, C++, C#, PR numbers (#745), versions (v1.26+, 16.5.1),
 *   and UPPER_SNAKE_CASE symbols (AUTH_GITHUB_ID).
 * - Avoids destructive stemming that corrupts technical terms.
 * - Emits both full compound tokens and camelCase/kebab-case parts.
 */
export function tokenizeTechnicalText(text: string): string[] {
  const trimmed = text.trim();
  if (!trimmed) return [];

  // Match technical identifiers, PR numbers, versions, C++/C#, and words.
  const rawMatches =
    trimmed.match(
      /#\d+|[a-zA-Z0-9_]+(?:[+#.-][a-zA-Z0-9_]+)*[+#]*|\.[a-zA-Z0-9_]+/g,
    ) ?? [];

  const tokens: string[] = [];

  for (const raw of rawMatches) {
    const clean = raw.replace(/^[.,;:!?()[\]{}"']+|[.,;:!?()[\]{}"']+$/g, "");
    if (!clean) continue;

    const lower = clean.toLowerCase();
    if (STOP_WORDS.has(lower)) continue;

    tokens.push(lower);

    if (SPECIAL_TECH_TOKENS.has(lower) || lower.startsWith("#")) {
      continue;
    }

    // Split camelCase (e.g. answerLoops -> answer, loops) and kebab/snake parts
    if (/[a-z][A-Z]/.test(clean) || /[-_]/.test(clean)) {
      const parts = clean
        .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
        .split(/[-_\s]+/)
        .map((p) => p.toLowerCase())
        .filter((p) => p.length > 1 && !STOP_WORDS.has(p));

      for (const part of parts) {
        if (part !== lower) tokens.push(part);
      }
    }
  }

  return tokens;
}
