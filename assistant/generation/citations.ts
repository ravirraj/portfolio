import type { KnowledgeChunk } from "../ingestion/schema.ts";
import type { RetrievedChunkResult } from "../retrieval/types.ts";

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

const CHUNK_ID_CORE = "[a-z0-9-]+::[a-z0-9-]+::\\d+";

export function normalizeCitationBrackets(text: string): string {
  // Replace Unicode lenticular brackets with ASCII brackets.
  let out = text
    .replace(/【([^】]+)】/g, "[$1]")
    .replace(/［([^］]+)］/g, "[$1]");

  // Normalize non-breaking / typographic hyphens and expand comma-separated chunk IDs
  // inside brackets (e.g. "[id1, id2]" -> "[id1] [id2]") so they match reliably.
  out = out.replace(/\[([^\]]*::[^\]]*)\]/g, (_full, inner: string) => {
    const normalizedInner = inner.replace(/[\u2010-\u2014\u2212]/g, "-");
    const ids = normalizedInner.match(new RegExp(CHUNK_ID_CORE, "gi"));
    if (!ids || ids.length === 0) return `[${normalizedInner}]`;
    return ids.map((id) => `[${id}]`).join(" ");
  });

  return out;
}

export function extractBracketCitations(text: string): string[] {
  const normalized = normalizeCitationBrackets(text);
  const matches = normalized.match(new RegExp(`\\[(${CHUNK_ID_CORE})\\]`, "gi")) ?? [];
  return Array.from(
    new Set(matches.map((m) => m.slice(1, -1).trim()).filter(Boolean)),
  );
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
