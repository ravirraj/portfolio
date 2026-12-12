export const CHUNK_ID_CORE = "[a-z0-9-]+::[a-z0-9-]+::\\d+";

/**
 * Shared, dependency-free citation bracket normalization reused by both
 * backend validation and frontend display rendering.
 * - Converts Unicode lenticular brackets (`【...】` / `［...］`) to ASCII brackets.
 * - Normalizes typographic/non-breaking hyphens (`\u2010–\u2014`, `\u2212`) to `-`.
 * - Expands comma-separated chunk IDs inside brackets (`[id1, id2]` → `[id1] [id2]`).
 * - Preserves Markdown newlines and surrounding whitespace.
 */
export function normalizeCitationBrackets(text: string): string {
  const asciiBrackets = text
    .replace(/【([^】]+)】/g, "[$1]")
    .replace(/［([^］]+)］/g, "[$1]");

  const chunkIdRe = new RegExp(CHUNK_ID_CORE, "gi");
  return asciiBrackets.replace(/\[([^\]]*::[^\]]*)\]/g, (_full, inner: string) => {
    const fixed = inner.replace(/[\u2010-\u2014\u2212]/g, "-");
    const ids = fixed.match(chunkIdRe);
    if (!ids || ids.length === 0) return `[${fixed}]`;
    return ids.map((id) => `[${id}]`).join(" ");
  });
}

export function extractNormalizedChunkIds(text: string): string[] {
  const normalized = normalizeCitationBrackets(text);
  const matches =
    normalized.match(new RegExp(`\\[(${CHUNK_ID_CORE})\\]`, "gi")) ?? [];
  return Array.from(
    new Set(matches.map((m) => m.slice(1, -1).trim()).filter(Boolean)),
  );
}
