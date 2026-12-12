import type { ValidatedSource } from "./types.ts";

export interface DisplaySource {
  citationNumber: number;
  label: string;
  url: string;
  chunkIds: string[];
  chunkCount: number;
  category: string;
  projectOrRepo?: string;
}

export interface DeduplicatedSourcesResult {
  items: DisplaySource[];
  numberByChunkId: Map<string, number>;
}

const NAMED_HTML_ENTITIES: Record<string, string> = {
  "&nbsp;": " ",
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#39;": "'",
  "&apos;": "'",
  "&ndash;": "–",
  "&mdash;": "—",
  "&hellip;": "…",
  "&middot;": "·",
};

/**
 * Decodes common HTML entities (including numeric hex/decimal artifacts such as
 * `&#x20;` or `&#32;`) so encoded tokens never appear visibly in chat answers.
 */
export function decodeHtmlEntities(text: string): string {
  if (!text.includes("&")) return text;
  return text
    .replace(/&#x([0-9a-f]+);/gi, (full, hex: string) => {
      const code = Number.parseInt(hex, 16);
      if (!Number.isFinite(code) || code < 0x20 || code > 0x10ffff) return full;
      return String.fromCodePoint(code);
    })
    .replace(/&#(\d+);/g, (full, dec: string) => {
      const code = Number.parseInt(dec, 10);
      if (!Number.isFinite(code) || code < 0x20 || code > 0x10ffff) return full;
      return String.fromCodePoint(code);
    })
    .replace(
      /&(?:nbsp|amp|lt|gt|quot|apos|ndash|mdash|hellip|middot);/gi,
      (entity) => NAMED_HTML_ENTITIES[entity.toLowerCase()] ?? entity,
    );
}

export function isSafeHref(href: string): boolean {
  const trimmed = href.trim();
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) return true;
  try {
    const url = new URL(trimmed);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

export function normalizeCanonicalUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (trimmed.startsWith("/")) {
    return trimmed.replace(/\/+$/, "") || "/";
  }
  try {
    const parsed = new URL(trimmed);
    const path = parsed.pathname.replace(/\/+$/, "");
    return `${parsed.origin}${path}${parsed.search}`;
  } catch {
    return trimmed;
  }
}

function truncateLabel(label: string, maxLen = 36): string {
  const cleaned = label.replace(/\s+/g, " ").trim();
  if (cleaned.length <= maxLen) return cleaned;
  return `${cleaned.slice(0, maxLen - 1).trimEnd()}…`;
}

/**
 * Produces a short, human-readable source label without concatenating multiple
 * section titles or falling back to unreadable strings.
 */
export function formatSourceLabel(source: ValidatedSource): string {
  const url = source.url.trim();
  const repo = source.projectOrRepo?.trim();

  // Exact GitHub PR URLs
  const prUrlMatch = url.match(/github\.com\/[^/]+\/([^/]+)\/pull\/(\d+)/i);
  if (prUrlMatch) {
    const ownerRepo = repo || prUrlMatch[1];
    return `${ownerRepo} — PR #${prUrlMatch[2]}`;
  }

  // Exact GitHub repository URLs (not generic user profile)
  const repoUrlMatch = url.match(/github\.com\/[^/]+\/([^/?#]+)\/?$/i);
  if (repoUrlMatch) {
    const displayName = repo
      ? repo.toLowerCase() === "portfolio"
        ? "Portfolio"
        : repo
      : repoUrlMatch[1];
    return `${displayName} — GitHub`;
  }

  // Generic GitHub profile
  if (/^https?:\/\/(www\.)?github\.com\/[^/?#]+\/?$/i.test(url)) {
    return repo ? `${repo} — GitHub` : "GitHub";
  }

  // Résumé
  if (url === "/resume" || url.endsWith("/resume")) {
    return "Résumé";
  }

  // Skills section
  if (url.endsWith("/#stack")) {
    return "Technical Stack";
  }

  // Internal project pages
  if (url.includes("/projects/")) {
    return repo ? `${repo} — Case Study` : truncateLabel(source.title);
  }

  // Root portfolio URL
  if (
    url === "/" ||
    /^https?:\/\/(www\.)?ravirraj\.dev\/?$/i.test(url)
  ) {
    if (source.category === "profile") return "Raviraj Patil — Portfolio";
    if (source.category === "skills") return "Technical Stack";
    if (source.category === "education") return "Education";
    if (source.category === "portfolio" || source.category === "decision") {
      return "Portfolio — Architecture";
    }
    return "Portfolio";
  }

  return truncateLabel(repo ? `${repo} — ${source.title}` : source.title);
}

/**
 * Deduplicates citations that share the same canonical URL while keeping
 * stable 1-based citation numbering for both inline references and source chips.
 */
export function deduplicateSources(
  sources: ValidatedSource[] = [],
): DeduplicatedSourcesResult {
  const items: DisplaySource[] = [];
  const byUrl = new Map<string, DisplaySource>();
  const numberByChunkId = new Map<string, number>();

  for (const src of sources) {
    const canonical = normalizeCanonicalUrl(src.url);
    const existing = byUrl.get(canonical);
    if (existing) {
      if (!existing.chunkIds.includes(src.id)) {
        existing.chunkIds.push(src.id);
        existing.chunkCount += 1;
      }
      numberByChunkId.set(src.id, existing.citationNumber);
      continue;
    }

    const citationNumber = items.length + 1;
    const entry: DisplaySource = {
      citationNumber,
      label: formatSourceLabel(src),
      url: src.url,
      chunkIds: [src.id],
      chunkCount: 1,
      category: src.category,
      projectOrRepo: src.projectOrRepo,
    };
    items.push(entry);
    byUrl.set(canonical, entry);
    numberByChunkId.set(src.id, citationNumber);
  }

  return { items, numberByChunkId };
}

/**
 * Replaces raw internal chunk IDs (both ASCII `[id]` and Unicode `【id】` / `［id］`)
 * with clean deduplicated numbered references `[1]`, `[2]` matching `Sources`,
 * hides incomplete streaming chunk-ID tails, and decodes HTML entities.
 */
export function replaceChunkIdsForDisplay(
  text: string,
  sources: ValidatedSource[] = [],
): string {
  const { numberByChunkId } = deduplicateSources(sources);

  let normalized = decodeHtmlEntities(text)
    .replace(/【([^】]+)】/g, "[$1]")
    .replace(/［([^］]+)］/g, "[$1]");

  // Normalize typographic hyphens and expand comma-separated chunk IDs inside brackets.
  normalized = normalized.replace(/\[([^\]]*::[^\]]*)\]/g, (_full, inner: string) => {
    const fixed = inner.replace(/[\u2010-\u2014\u2212]/g, "-");
    const ids = fixed.match(/[a-z0-9-]+::[a-z0-9-]+::\d+/gi);
    if (!ids || ids.length === 0) return `[${fixed}]`;
    return ids.map((id) => `[${id}]`).join(" ");
  });

  return normalized
    .replace(/\[([a-z0-9-]+::[a-z0-9-]+::\d+)\]/gi, (_full, id: string) => {
      const num = numberByChunkId.get(id);
      return num ? `[${num}]` : "";
    })
    // Hide partial internal chunk ID brackets while streaming mid-token
    .replace(/[\[\【\［][a-z0-9-\u2010-\u2014]+::[a-z0-9-:\u2010-\u2014,\s]*$/i, "")
    // Collapse duplicate adjacent identical citation markers like "[1] [1]" -> "[1]"
    .replace(/(\[\d+\])(?:\s*\1)+/g, "$1")
    .replace(/[ \t]{2,}/g, " ");
}
