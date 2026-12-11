import {
  estimateTokens,
  normalizeForSearch,
  normalizeMarkdownSource,
  sha256,
} from "./normalize.ts";
import {
  validateKnowledgeChunk,
  type KnowledgeChunk,
  type SourceDocument,
} from "./schema.ts";

export interface ChunkingOptions {
  targetMinTokens?: number;
  targetMaxTokens?: number;
  overlapParagraphs?: number;
}

interface SectionBlock {
  headingPath: string[];
  sectionHeading: string;
  body: string;
}

function slugify(text: string): string {
  return (
    text
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "section"
  );
}

/**
 * Splits Markdown into heading-bounded sections while keeping fenced code blocks intact.
 */
function splitMarkdownSections(markdown: string, docTitle: string): SectionBlock[] {
  const lines = normalizeMarkdownSource(markdown).split("\n");
  const sections: SectionBlock[] = [];
  const headingStack: { level: number; text: string }[] = [];
  let buffer: string[] = [];
  let inCodeFence = false;

  const flush = () => {
    const body = buffer.join("\n").trim();
    buffer = [];
    if (!body) return;
    const path =
      headingStack.length > 0
        ? headingStack.map((h) => h.text)
        : [docTitle];
    sections.push({
      headingPath: path,
      sectionHeading: path[path.length - 1],
      body,
    });
  };

  for (const line of lines) {
    if (line.trim().startsWith("```")) {
      inCodeFence = !inCodeFence;
      buffer.push(line);
      continue;
    }

    if (!inCodeFence) {
      const match = /^(#{1,6})\s+(.+)$/.exec(line);
      if (match) {
        flush();
        const level = match[1].length;
        const text = match[2].trim();
        while (
          headingStack.length > 0 &&
          headingStack[headingStack.length - 1].level >= level
        ) {
          headingStack.pop();
        }
        headingStack.push({ level, text });
        continue;
      }
    }

    buffer.push(line);
  }

  flush();
  return sections;
}

/**
 * Splits a section body into paragraphs without breaking fenced code blocks.
 */
function splitParagraphsSafe(body: string): string[] {
  const lines = body.split("\n");
  const paragraphs: string[] = [];
  let current: string[] = [];
  let inCodeFence = false;

  for (const line of lines) {
    if (line.trim().startsWith("```")) {
      inCodeFence = !inCodeFence;
      current.push(line);
      continue;
    }
    if (!inCodeFence && line.trim() === "") {
      const text = current.join("\n").trim();
      if (text) paragraphs.push(text);
      current = [];
      continue;
    }
    current.push(line);
  }

  const tail = current.join("\n").trim();
  if (tail) paragraphs.push(tail);
  return paragraphs;
}

function extractEntities(text: string, doc: SourceDocument): string[] {
  const found = new Set<string>(doc.technologies);
  if (doc.projectOrRepo) found.add(doc.projectOrRepo);

  const prMatches = text.match(/#\d{2,5}/g);
  if (prMatches) {
    for (const pr of prMatches) found.add(pr);
  }

  return Array.from(found);
}

/**
 * Semantically chunks a validated SourceDocument into deterministic KnowledgeChunks.
 */
export function chunkDocument(
  doc: SourceDocument,
  options: ChunkingOptions = {},
): KnowledgeChunk[] {
  const maxTokens = options.targetMaxTokens ?? 350;
  const overlapParagraphs = options.overlapParagraphs ?? 0;

  const sections = splitMarkdownSections(doc.content, doc.title);
  const chunks: KnowledgeChunk[] = [];
  const seenHashes = new Set<string>();
  const headingCounts = new Map<string, number>();

  for (const section of sections) {
    const paragraphs = splitParagraphsSafe(section.body);
    if (paragraphs.length === 0) continue;

    const groups: string[][] = [];
    let currentGroup: string[] = [];
    let currentTokens = 0;

    for (const para of paragraphs) {
      const paraTokens = estimateTokens(para);
      if (
        currentGroup.length > 0 &&
        currentTokens + paraTokens > maxTokens
      ) {
        groups.push(currentGroup);
        const overlap =
          overlapParagraphs > 0
            ? currentGroup.slice(-overlapParagraphs)
            : [];
        currentGroup = [...overlap, para];
        currentTokens = estimateTokens(currentGroup.join("\n\n"));
      } else {
        currentGroup.push(para);
        currentTokens += paraTokens;
      }
    }
    if (currentGroup.length > 0) {
      groups.push(currentGroup);
    }

    const headingSlug = slugify(section.sectionHeading);

    for (const group of groups) {
      const rawBody = group.join("\n\n").trim();
      const contextualContent = `## ${section.headingPath.join(" > ")}\n\n${rawBody}`;
      const normalizedText = normalizeForSearch(contextualContent);
      const contentHash = sha256(normalizedText);

      if (seenHashes.has(contentHash)) continue;
      seenHashes.add(contentHash);

      const idx = headingCounts.get(headingSlug) ?? 0;
      headingCounts.set(headingSlug, idx + 1);

      const chunk: KnowledgeChunk = {
        id: `${doc.id}::${headingSlug}::${idx}`,
        parentDocumentId: doc.id,
        sectionHeading: section.sectionHeading,
        content: contextualContent,
        normalizedText,
        sourceReference: doc.sourceUrl,
        category: doc.category,
        entities: extractEntities(contextualContent, doc),
        technologies: doc.technologies,
        metadata: {
          sourceType: doc.sourceType,
          sourcePath: doc.sourcePath,
          projectOrRepo: doc.projectOrRepo,
          verificationStatus: doc.verificationStatus,
          headingPath: section.headingPath,
          chunkIndex: chunks.length,
          isUntrustedEvidence: true,
        },
        contentHash,
        approxTokens: estimateTokens(contextualContent),
      };

      validateKnowledgeChunk(chunk);
      chunks.push(chunk);
    }
  }

  return chunks;
}
