import type { KnowledgeChunk } from "../ingestion/schema.ts";
import { tokenizeTechnicalText } from "./tokenizer.ts";
import type {
  AnswerSufficiency,
  ContextStrategy,
  EvidenceStrength,
  RetrievedChunkResult,
  TopicRelevance,
} from "./types.ts";

export interface ContextSelectionOptions {
  query?: string;
  strategy?: ContextStrategy | "auto";
  /** Pre-resolved intent hint from `classifyQueryScope()` (avoids re-regexing). */
  isBroadOverview?: boolean;
  maxContextTokens?: number;
  maxFullContextCorpusTokens?: number;
  maxFullContextTokens?: number;
  maxChunksPerDocument?: number;
  minSemanticScore?: number;
  minLexicalScore?: number;
  allChunks?: KnowledgeChunk[];
  allowedChunkIds?: Set<string>;
}

export interface ContextSelectionResult {
  selected: RetrievedChunkResult[];
  strategyUsed: ContextStrategy;
  contextText: string;
  totalContextTokens: number;
  insufficientEvidence: boolean;
  evidenceStrength: EvidenceStrength;
  topicRelevance: TopicRelevance;
  answerSufficiency: AnswerSufficiency;
}

function tokenJaccard(a: string, b: string): number {
  const setA = new Set(a.toLowerCase().split(/\s+/).filter(Boolean));
  const setB = new Set(b.toLowerCase().split(/\s+/).filter(Boolean));
  if (setA.size === 0 || setB.size === 0) return 0;
  let intersection = 0;
  for (const tok of setA) {
    if (setB.has(tok)) intersection++;
  }
  return intersection / (setA.size + setB.size - intersection);
}

function computeQueryTermCoverage(
  query: string,
  selected: RetrievedChunkResult[],
): number {
  const qTokens = Array.from(new Set(tokenizeTechnicalText(query)));
  if (qTokens.length === 0) return 0;
  const combined = selected
    .map((s) => `${s.sectionHeading} ${s.content}`)
    .join(" ")
    .toLowerCase();
  const matched = qTokens.filter((t) => combined.includes(t)).length;
  return matched / qTokens.length;
}

function isBroadOrComparativeQuery(query: string): boolean {
  return /\b(compare|comparison|difference|differ|across|outside|strongest|overview|summary|everything|all|personal\s+projects?|featured\s+projects?|open[\s-]?source|contributions?|projects?\b|what\s+has\s+(?:he|raviraj)|has\s+(?:he|raviraj)\s+(?:built|worked|shipped)|have\s+you\s+built|kya\s+isne|kya\s+yeh|bhai\s+ne|kaunse|konse|banaye|banaya|batao)\b/i.test(
    query,
  );
}

function isExactLookupQuery(query: string): boolean {
  return (
    /#\d{2,5}/.test(query) || /\b[A-Z]{2,}_[A-Z0-9_]+\b/.test(query)
  );
}

function formatContextText(selected: RetrievedChunkResult[]): string {
  return selected
    .map(
      (c, i) =>
        `[${i + 1}] (${c.chunkId} | ${c.sourceReference})\n${c.content}`,
    )
    .join("\n\n---\n\n");
}

/**
 * Selects context using one of three adaptive strategies (`direct_lookup`,
 * `hybrid`, or `full_context`) and separates topic relevance from answer sufficiency.
 */
export function selectContext(
  candidates: RetrievedChunkResult[],
  chunkMap: Map<string, KnowledgeChunk>,
  options: ContextSelectionOptions = {},
): ContextSelectionResult {
  const query = options.query ?? "";
  const requestedStrategy = options.strategy ?? "auto";
  const maxTokens = options.maxContextTokens ?? 1400;
  const maxFullCorpusTokens = options.maxFullContextCorpusTokens ?? 4000;
  const maxFullTokens = options.maxFullContextTokens ?? 3200;
  const minSemanticScore = options.minSemanticScore ?? 0.32;
  const minLexicalScore = options.minLexicalScore ?? 2.2;

  const allCorpusChunks = options.allChunks ?? Array.from(chunkMap.values());
  const corpusChunks = options.allowedChunkIds
    ? allCorpusChunks.filter((c) => options.allowedChunkIds!.has(c.id))
    : allCorpusChunks;
  const corpusTokens = corpusChunks.reduce((s, c) => s + c.approxTokens, 0);

  const meaningful = candidates.filter((c) => {
    const lex = c.lexicalScore ?? 0;
    const sem = c.semanticScore ?? 0;
    if (c.mode === "lexical") return lex >= minLexicalScore;
    if (c.mode === "semantic") return sem >= minSemanticScore;
    const hasLexical = lex >= minLexicalScore && (sem >= 0.15 || lex >= 3.2);
    const hasSemantic = sem >= minSemanticScore;
    return hasLexical || hasSemantic;
  });

  const maxLex =
    meaningful.length > 0
      ? Math.max(...meaningful.map((s) => s.lexicalScore ?? 0))
      : 0;
  const maxSem =
    meaningful.length > 0
      ? Math.max(...meaningful.map((s) => s.semanticScore ?? 0))
      : 0;

  // Determine whether full_context fallback is warranted.
  const canUseFullContext =
    corpusChunks.length > 0 && corpusTokens <= maxFullCorpusTokens;
  const isBroad = options.isBroadOverview ?? isBroadOrComparativeQuery(query);
  const isLowConfidenceHybrid =
    meaningful.length > 0 && maxLex < 3.5 && maxSem < 0.42;
  const hasAnySignal =
    candidates.some((c) => (c.lexicalScore ?? 0) >= 2.0 || (c.semanticScore ?? 0) >= 0.28) ||
    isBroad;

  let strategyUsed: ContextStrategy = "hybrid";
  if (requestedStrategy !== "auto") {
    strategyUsed = requestedStrategy;
  } else if (
    isExactLookupQuery(query) &&
    meaningful.length > 0 &&
    maxLex >= 4.5
  ) {
    strategyUsed = "direct_lookup";
  } else if (
    canUseFullContext &&
    (isBroad || (isLowConfidenceHybrid && hasAnySignal))
  ) {
    strategyUsed = "full_context";
  }

  if (strategyUsed === "full_context" && canUseFullContext) {
    const candidateRankMap = new Map(
      candidates.map((c) => [c.chunkId, c]),
    );
    // Prioritize ranked candidates first, then remaining corpus chunks within budget.
    const ordered: KnowledgeChunk[] = [];
    const seen = new Set<string>();

    for (const c of candidates) {
      if (options.allowedChunkIds && !options.allowedChunkIds.has(c.chunkId)) {
        continue;
      }
      const k = chunkMap.get(c.chunkId);
      if (k && !seen.has(k.id)) {
        seen.add(k.id);
        ordered.push(k);
      }
    }
    for (const k of corpusChunks) {
      if (options.allowedChunkIds && !options.allowedChunkIds.has(k.id)) {
        continue;
      }
      if (!seen.has(k.id)) {
        seen.add(k.id);
        ordered.push(k);
      }
    }

    const selected: RetrievedChunkResult[] = [];
    let totalTokens = 0;
    for (const k of ordered) {
      if (totalTokens + k.approxTokens > maxFullTokens && selected.length > 0) {
        continue;
      }
      const prev = candidateRankMap.get(k.id);
      selected.push({
        chunkId: k.id,
        parentDocumentId: k.parentDocumentId,
        sectionHeading: k.sectionHeading,
        content: k.content,
        sourceReference: k.sourceReference,
        category: k.category,
        technologies: k.technologies,
        metadata: k.metadata,
        approxTokens: k.approxTokens,
        mode: prev?.mode ?? "hybrid",
        finalRank: selected.length + 1,
        lexicalRank: prev?.lexicalRank,
        lexicalScore: prev?.lexicalScore,
        semanticRank: prev?.semanticRank,
        semanticScore: prev?.semanticScore,
        fusionScore: prev?.fusionScore,
      });
      totalTokens += k.approxTokens;
    }

    const coverage = computeQueryTermCoverage(query, selected);
    const topicRelevance: TopicRelevance =
      maxLex >= 4.5 || maxSem >= 0.42
        ? "high"
        : hasAnySignal
          ? "moderate"
          : "low";
    const answerSufficiency: AnswerSufficiency =
      coverage >= 0.65 ? "sufficient" : coverage >= 0.35 ? "partial" : "unverified";

    return {
      selected,
      strategyUsed: "full_context",
      contextText: formatContextText(selected),
      totalContextTokens: totalTokens,
      insufficientEvidence: false,
      evidenceStrength: coverage >= 0.65 ? "strong" : "partial",
      topicRelevance,
      answerSufficiency,
    };
  }

  if (meaningful.length === 0) {
    return {
      selected: [],
      strategyUsed: strategyUsed === "full_context" ? "hybrid" : strategyUsed,
      contextText: "",
      totalContextTokens: 0,
      insufficientEvidence: true,
      evidenceStrength: "out-of-scope",
      topicRelevance: "none",
      answerSufficiency: "insufficient",
    };
  }

  const entityKey = (c: RetrievedChunkResult) =>
    (c.metadata.projectOrRepo ?? c.parentDocumentId).toLowerCase();
  const distinctEntities = new Set(meaningful.map(entityKey)).size;
  const maxPerEntity =
    options.maxChunksPerDocument ??
    (strategyUsed === "direct_lookup"
      ? 2
      : distinctEntities <= 1
        ? 4
        : 2);

  // For direct_lookup, prioritize chunks whose sectionHeading directly contains
  // the exact lookup token (e.g., #745 or SYMBOL_NAME) over passing mentions.
  const orderedMeaningful =
    strategyUsed === "direct_lookup"
      ? (() => {
          const exactTokens = [
            ...(query.match(/#\d{2,5}/g) ?? []),
            ...(query.match(/\b[A-Z]{2,}_[A-Z0-9_]+\b/g) ?? []),
          ].map((t) => t.toLowerCase());
          if (exactTokens.length === 0) return meaningful;
          return [...meaningful].sort((a, b) => {
            const aHit = exactTokens.some((t) =>
              a.sectionHeading.toLowerCase().includes(t),
            )
              ? 1
              : 0;
            const bHit = exactTokens.some((t) =>
              b.sectionHeading.toLowerCase().includes(t),
            )
              ? 1
              : 0;
            return bHit - aHit;
          });
        })()
      : meaningful;

  const selected: RetrievedChunkResult[] = [];
  const entityCounts = new Map<string, number>();
  let totalTokens = 0;

  for (const item of orderedMeaningful) {
    if (totalTokens + item.approxTokens > maxTokens && selected.length > 0) {
      continue;
    }

    const key = entityKey(item);
    const count = entityCounts.get(key) ?? 0;
    if (count >= maxPerEntity) continue;

    const rawChunk = chunkMap.get(item.chunkId);
    const norm = rawChunk?.normalizedText ?? item.content;
    const isDuplicate = selected.some((s) => {
      const sNorm = chunkMap.get(s.chunkId)?.normalizedText ?? s.content;
      return tokenJaccard(norm, sNorm) >= 0.88;
    });
    if (isDuplicate) continue;

    selected.push({ ...item, finalRank: selected.length + 1 });
    entityCounts.set(key, count + 1);
    totalTokens += item.approxTokens;

    if (strategyUsed === "direct_lookup" && selected.length >= 4) break;
  }

  if (selected.length === 0) {
    return {
      selected: [],
      strategyUsed,
      contextText: "",
      totalContextTokens: 0,
      insufficientEvidence: true,
      evidenceStrength: "insufficient",
      topicRelevance: "none",
      answerSufficiency: "insufficient",
    };
  }

  const selectedProjects = new Set(
    selected.map((s) => s.metadata.projectOrRepo).filter(Boolean),
  );
  const coverage = query ? computeQueryTermCoverage(query, selected) : 1;

  const topicRelevance: TopicRelevance =
    maxLex >= 5.0 || maxSem >= 0.45
      ? "high"
      : maxLex >= 2.2 || maxSem >= 0.32
        ? "moderate"
        : "low";

  const answerSufficiency: AnswerSufficiency =
    coverage >= 0.6 && (maxLex >= 4.0 || maxSem >= 0.4)
      ? "sufficient"
      : coverage >= 0.35
        ? "partial"
        : "unverified";

  let evidenceStrength: EvidenceStrength = "partial";
  if (answerSufficiency === "sufficient" && (maxLex >= 6.0 || maxSem >= 0.48)) {
    evidenceStrength =
      selectedProjects.size >= 3 && maxLex < 7.0 ? "ambiguous" : "strong";
  } else if (selectedProjects.size >= 3) {
    evidenceStrength = "ambiguous";
  }

  return {
    selected,
    strategyUsed,
    contextText: formatContextText(selected),
    totalContextTokens: totalTokens,
    insufficientEvidence: false,
    evidenceStrength,
    topicRelevance,
    answerSufficiency,
  };
}
