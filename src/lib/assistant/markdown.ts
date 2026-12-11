import type { ValidatedSource } from "./types.ts";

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

/**
 * Replaces raw internal chunk IDs (both ASCII `[id]` and Unicode `【id】` / `［id］`)
 * with clean numbered references `[1]`, `[2]` when mapped in `sources`, or strips
 * unmapped internal chunk IDs so raw IDs are never shown to visitors.
 */
export function replaceChunkIdsForDisplay(
  text: string,
  sources: ValidatedSource[] = [],
): string {
  const indexById = new Map<string, number>();
  sources.forEach((s, idx) => indexById.set(s.id, idx + 1));

  const normalized = text
    .replace(/【([a-z0-9-]+::[a-z0-9-]+::\d+)】/gi, "[$1]")
    .replace(/［([a-z0-9-]+::[a-z0-9-]+::\d+)］/gi, "[$1]");

  return normalized
    .replace(/\[([a-z0-9-]+::[a-z0-9-]+::\d+)\]/gi, (_full, id: string) => {
      const num = indexById.get(id);
      return num ? `[${num}]` : "";
    })
    .replace(/[ \t]{2,}/g, " ");
}

export function formatSourceLabel(source: ValidatedSource): string {
  const prefix = source.projectOrRepo ? `${source.projectOrRepo} — ` : "";
  if (source.url.includes("/pull/")) {
    const pr = source.title.match(/PR\s*#\d+/i)?.[0];
    if (pr) return `${prefix}${pr}`;
  }
  if (source.url === "/resume" || source.url.endsWith("/resume")) {
    return "Résumé";
  }
  if (source.url.startsWith("https://github.com/")) {
    return `${prefix}${source.title.length > 28 ? "GitHub" : source.title}`;
  }
  return `${prefix}${source.title}`;
}
