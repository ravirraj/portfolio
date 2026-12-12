import crypto from "node:crypto";

/**
 * Deterministic SHA-256 hex digest for stable document/chunk IDs and content hashes.
 */
export function sha256(input: string): string {
  return crypto.createHash("sha256").update(input, "utf8").digest("hex");
}

/**
 * Cross-platform SHA-256 hex digest normalizing CRLF line endings to LF so
 * artifact generation, runtime validation, and tests agree on Windows and Linux.
 */
export function sha256Canonical(input: string): string {
  return sha256(input.replace(/\r\n/g, "\n"));
}

/**
 * Normalizes line endings and trims trailing whitespace while preserving
 * Markdown headings, code blocks, versions, PR numbers, and code symbols.
 */
export function normalizeMarkdownSource(raw: string): string {
  return raw
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * Produces search-normalized text without destroying technical identifiers:
 * preserves C/C++/C#, version numbers (v1.26, 16.5.1), PR numbers (#745),
 * and code symbols while collapsing excessive whitespace and stripping
 * decorative Markdown formatting tokens.
 */
export function normalizeForSearch(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/```[a-zA-Z0-9_-]*\n?/g, " ")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, "$1")
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, "$1 ($2)")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/\*{1,3}([^*\n]+)\*{1,3}/g, "$1")
    .replace(/(^|[^\w])_{1,2}([^_\n]+)_{1,2}(?=[^\w]|$)/g, "$1$2")
    .replace(/~{2}([^~\n]+)~{2}/g, "$1")
    .replace(/[ \t]+/g, " ")
    .replace(/\n+/g, " ")
    .trim();
}

/**
 * Approximates token count (~4 chars/token, bounded by word count) for
 * deterministic chunk sizing without tying to a specific tokenizer.
 */
export function estimateTokens(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  const wordCount = trimmed.split(/\s+/).length;
  const charEstimate = Math.ceil(trimmed.length / 4);
  return Math.max(wordCount, charEstimate);
}
