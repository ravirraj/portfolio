import {
  extractNormalizedChunkIds,
  normalizeCitationBrackets,
} from "../../src/lib/assistant/citations-shared.ts";
import type { KnowledgeChunk } from "../ingestion/schema.ts";
import type { RetrievedChunkResult } from "../retrieval/types.ts";

export { normalizeCitationBrackets };

export interface ValidatedCitation {
  id: string;
  title: string;
  url: string;
  category: string;
  projectOrRepo?: string;
}

export interface CitationValidationResult {
  validCitations: ValidatedCitation[];
  rejectedIds: string[];
  sanitizedAnswer: string;
}

const APPROVED_INTERNAL_PREFIXES = ["/", "/projects/", "/resume"];
const APPROVED_EXTERNAL_HOSTS = new Set([
  "github.com",
  "www.github.com",
  "linkedin.com",
  "www.linkedin.com",
  "ravirraj.dev",
  "www.ravirraj.dev",
]);

export function resolveSafeCitationUrl(sourceReference: string): string {
  const trimmed = sourceReference.trim();
  if (trimmed.startsWith("/")) {
    const clean = trimmed.split(/[\s#?]/)[0] ?? "/";
    if (
      APPROVED_INTERNAL_PREFIXES.some(
        (prefix) => clean === prefix || clean.startsWith(prefix),
      )
    ) {
      return trimmed;
    }
    return "/";
  }

  try {
    const parsed = new URL(trimmed);
    if (
      parsed.protocol === "https:" &&
      APPROVED_EXTERNAL_HOSTS.has(parsed.hostname.toLowerCase())
    ) {
      return parsed.toString();
    }
  } catch {
    // Non-URL references (e.g., local curated markdown identifiers) map to root portfolio.
  }

  return "/";
}

export function extractBracketCitations(text: string): string[] {
  return extractNormalizedChunkIds(text);
}

export function validateCitations(params: {
  answerText: string;
  explicitIds?: string[];
  allowedChunks: Array<KnowledgeChunk | RetrievedChunkResult>;
}): CitationValidationResult {
  const chunkLookup = new Map<
    string,
    {
      id: string;
      sectionHeading: string;
      sourceReference: string;
      category: string;
      projectOrRepo?: string;
    }
  >();

  for (const c of params.allowedChunks) {
    const id = "chunkId" in c ? c.chunkId : c.id;
    let sourceReference = c.sourceReference;
    // Use exact GitHub PR URL when a contribution chunk documents a specific PR.
    if (
      c.category === "contribution" &&
      /\bPR\s*#\d+/i.test(c.sectionHeading) &&
      !sourceReference.includes("/pull/")
    ) {
      const prUrlMatch = c.content.match(
        /https:\/\/github\.com\/[^\s)\]]+\/pull\/\d+/i,
      );
      if (prUrlMatch) {
        sourceReference = prUrlMatch[0];
      }
    }
    chunkLookup.set(id, {
      id,
      sectionHeading: c.sectionHeading,
      sourceReference,
      category: c.category,
      projectOrRepo: c.metadata.projectOrRepo,
    });
  }

  const normalizedAnswer = normalizeCitationBrackets(params.answerText);
  const candidateIds = Array.from(
    new Set([
      ...(params.explicitIds ?? []),
      ...extractBracketCitations(normalizedAnswer),
    ]),
  );

  const validCitations: ValidatedCitation[] = [];
  const rejectedIds: string[] = [];

  for (const id of candidateIds) {
    const chunk = chunkLookup.get(id);
    if (!chunk) {
      rejectedIds.push(id);
      continue;
    }
    validCitations.push({
      id: chunk.id,
      title: chunk.sectionHeading,
      url: resolveSafeCitationUrl(chunk.sourceReference),
      category: chunk.category,
      projectOrRepo: chunk.projectOrRepo,
    });
  }

  let sanitizedAnswer = normalizedAnswer;
  for (const badId of rejectedIds) {
    sanitizedAnswer = sanitizedAnswer.replaceAll(`[${badId}]`, "");
  }
  sanitizedAnswer = sanitizedAnswer.replace(/[ \t]{2,}/g, " ").trim();

  return {
    validCitations,
    rejectedIds,
    sanitizedAnswer,
  };
}

function canonicalCitationUrl(url: string): string {
  return url.trim().replace(/\/+$/, "").toLowerCase();
}

/**
 * Replaces internal `[chunkId]` markers with clean deduplicated 1-based `[1]`, `[2]`
 * markers matching the validated `sources` list, suitable for both web and SSH TUI.
 */
export function formatHumanReadableCitations(
  text: string,
  validCitations: ValidatedCitation[],
): string {
  const numberByChunkId = new Map<string, number>();
  const numberByUrl = new Map<string, number>();
  let nextNum = 1;

  for (const c of validCitations) {
    const canon = canonicalCitationUrl(c.url);
    let num = numberByUrl.get(canon);
    if (num === undefined) {
      num = nextNum++;
      numberByUrl.set(canon, num);
    }
    numberByChunkId.set(c.id, num);
  }

  let out = normalizeCitationBrackets(text);
  for (const [id, num] of numberByChunkId.entries()) {
    out = out.replaceAll(`[${id}]`, `[${num}]`);
  }
  // Strip any remaining unmapped internal chunk IDs (e.g., doc::section::0)
  out = out.replace(
    /\[[a-z0-9-]+::[a-z0-9-]+(?:::\d+)?\]/gi,
    "",
  );
  // Collapse duplicate adjacent markers like "[1] [1]" -> "[1]"
  out = out.replace(/(\[\d+\])(?:\s*\1)+/g, "$1");
  return out.replace(/[ \t]{2,}/g, " ");
}

/**
 * Incrementally rewrites internal `[chunkId]` citation markers into `[1]`, `[2]`
 * across fragmented SSE deltas so raw chunk IDs are never streamed to clients.
 */
export class StreamingCitationRewriter {
  private readonly chunkLookup = new Map<string, ValidatedCitation>();
  private readonly numberByUrl = new Map<string, number>();
  private readonly numberByChunkId = new Map<string, number>();
  private nextNum = 1;
  private buffer = "";

  constructor(allowedChunks: Array<KnowledgeChunk | RetrievedChunkResult>) {
    for (const c of allowedChunks) {
      const id = "chunkId" in c ? c.chunkId : c.id;
      let sourceReference = c.sourceReference;
      if (
        c.category === "contribution" &&
        /\bPR\s*#\d+/i.test(c.sectionHeading) &&
        !sourceReference.includes("/pull/")
      ) {
        const prUrlMatch = c.content.match(
          /https:\/\/github\.com\/[^\s)\]]+\/pull\/\d+/i,
        );
        if (prUrlMatch) {
          sourceReference = prUrlMatch[0];
        }
      }
      this.chunkLookup.set(id, {
        id,
        title: c.sectionHeading,
        url: resolveSafeCitationUrl(sourceReference),
        category: c.category,
        projectOrRepo: c.metadata.projectOrRepo,
      });
    }
  }

  private resolveChunkNumber(id: string): string {
    const chunk = this.chunkLookup.get(id);
    if (!chunk) return "";
    const existing = this.numberByChunkId.get(id);
    if (existing !== undefined) return `[${existing}]`;
    const canon = canonicalCitationUrl(chunk.url);
    let num = this.numberByUrl.get(canon);
    if (num === undefined) {
      num = this.nextNum++;
      this.numberByUrl.set(canon, num);
    }
    this.numberByChunkId.set(id, num);
    return `[${num}]`;
  }

  push(delta: string): string {
    this.buffer += delta;
    let out = "";

    while (this.buffer.length > 0) {
      const openIdx = this.buffer.search(/[\[\【\［]/);
      if (openIdx === -1) {
        out += this.buffer;
        this.buffer = "";
        break;
      }

      if (openIdx > 0) {
        out += this.buffer.slice(0, openIdx);
        this.buffer = this.buffer.slice(openIdx);
      }

      const closeIdx = this.buffer.search(/[\]\】\］]/);
      if (closeIdx === -1) {
        // Hold partial bracket only if it could be an internal chunk ID (or short prefix)
        const looksLikeChunkPrefix =
          this.buffer.length <= 140 &&
          /^[\[\【\［][a-z0-9-\u2010-\u2014:,\s]*$/i.test(this.buffer);
        if (looksLikeChunkPrefix) {
          break;
        }
        // Not a chunk ID (e.g., markdown link text with spaces/punctuation); flush opening char
        out += this.buffer[0];
        this.buffer = this.buffer.slice(1);
        continue;
      }

      const bracketed = this.buffer.slice(0, closeIdx + 1);
      this.buffer = this.buffer.slice(closeIdx + 1);

      const normalized = normalizeCitationBrackets(bracketed);
      const ids = extractBracketCitations(normalized);
      if (ids.length > 0) {
        const replaced = ids
          .map((id) => this.resolveChunkNumber(id))
          .filter(Boolean)
          .join(" ");
        out += replaced;
      } else {
        out += bracketed;
      }
    }

    return out;
  }

  flush(): string {
    const rest = this.buffer;
    this.buffer = "";
    return rest.replace(
      /[\[\【\［][a-z0-9-\u2010-\u2014]+::[a-z0-9-:\u2010-\u2014,\s]*$/i,
      "",
    );
  }
}
