import { PORTFOLIO } from "../../src/data/portfolio.ts";
import type { ValidatedCitation } from "../generation/citations.ts";
import type { KnowledgeChunk } from "../ingestion/schema.ts";

export interface FastPathMatch {
  answer: string;
  sources: ValidatedCitation[];
  relatedProjects: string[];
  suggestedFollowUps: string[];
}

const EXPLANATORY_RE =
  /\b(how|why|explain|compare|difference|difficult|challenge|architecture|problem|implement|work|works|built|did he build)\b/i;

function findChunkCitation(
  chunks: KnowledgeChunk[],
  predicate: (c: KnowledgeChunk) => boolean,
  fallbackUrl: string,
): ValidatedCitation[] {
  const match = chunks.find(predicate);
  if (!match) return [];
  return [
    {
      id: match.id,
      title: match.sectionHeading,
      url: fallbackUrl || match.sourceReference,
      category: match.category,
      projectOrRepo: match.metadata.projectOrRepo,
    },
  ];
}

export function tryFactualFastPath(
  query: string,
  chunks: KnowledgeChunk[],
  hasHistory: boolean,
): FastPathMatch | null {
  if (hasHistory) return null;
  const trimmed = query.trim();
  if (!trimmed || EXPLANATORY_RE.test(trimmed)) return null;

  const lower = trimmed.toLowerCase();

  // 1. Exact PR lookup (e.g. "PR #745", "link to PR 605")
  const prMatch = trimmed.match(/\bpr\s*#?(\d{3,4})\b|#(\d{3,4})\b/i);
  if (prMatch) {
    const num = Number(prMatch[1] ?? prMatch[2]);
    for (const contrib of PORTFOLIO.contributions) {
      const pr = contrib.prs.find((p) => p.number === num);
      if (pr) {
        const sources = findChunkCitation(
          chunks,
          (c) =>
            c.parentDocumentId.startsWith("contribution-") &&
            c.sectionHeading.includes(`#${num}`),
          pr.url,
        );
        return {
          answer: `In **${contrib.company}**, Raviraj shipped **PR #${pr.number}: ${pr.title}** (merged ${pr.mergedAt}). ${pr.description} (${pr.url})`,
          sources,
          relatedProjects: [contrib.company],
          suggestedFollowUps: [
            `What other PRs did Raviraj ship in ${contrib.company}?`,
          ],
        };
      }
    }
  }

  // 2. Resume link
  if (
    /\b(resume|résumé|cv)\b/i.test(lower) &&
    /\b(link|url|where|view|see|download|get|share|find)\b/i.test(lower)
  ) {
    const sources = findChunkCitation(
      chunks,
      (c) => c.parentDocumentId === "profile-raviraj-patil",
      "/resume",
    );
    return {
      answer: `You can view Raviraj Patil's résumé directly on his portfolio at [/resume](/resume) (${PORTFOLIO.siteUrl}/resume).`,
      sources,
      relatedProjects: [],
      suggestedFollowUps: [
        "What is Raviraj's technical stack?",
        "What open-source contributions has he made?",
      ],
    };
  }

  // 3. Direct social / contact links (only when no specific project is named)
  const mentionsProject =
    /\b(echoid|inkrush|terminal\s*chat|shat|anatomy|answerloops|oxynote)\b/i.test(
      lower,
    );
  if (
    !mentionsProject &&
    /\b(github|linkedin|email|contact)\b/i.test(lower) &&
    /\b(link|url|profile|address|reach|what is|where|share|handle)\b/i.test(
      lower,
    )
  ) {
    const github = PORTFOLIO.socials.find((s) => s.label === "GitHub")?.href;
    const linkedin = PORTFOLIO.socials.find((s) => s.label === "LinkedIn")?.href;
    const sources = findChunkCitation(
      chunks,
      (c) => c.parentDocumentId === "profile-raviraj-patil",
      PORTFOLIO.siteUrl,
    );
    return {
      answer: `You can reach Raviraj Patil via:\n- **GitHub**: ${github}\n- **LinkedIn**: ${linkedin}\n- **Email**: ${PORTFOLIO.email}`,
      sources,
      relatedProjects: [],
      suggestedFollowUps: [],
    };
  }

  // 4. Graduation / SGPA / Availability
  if (
    /\b(graduation|graduate|expected\s*2027|sgpa|cgpa|gpa|availability|available\s+for)\b/i.test(
      lower,
    )
  ) {
    const sources = findChunkCitation(
      chunks,
      (c) => c.parentDocumentId === "profile-raviraj-patil",
      "/resume",
    );
    return {
      answer: `Raviraj Patil is a Computer Engineering undergraduate at Savitribai Phule Pune University (**Expected graduation: 2027**, **SGPA 9.4/10 in Sem 6**) in ${PORTFOLIO.location}. Availability: **${PORTFOLIO.availability.label}**.`,
      sources,
      relatedProjects: [],
      suggestedFollowUps: ["What backend systems has he built?"],
    };
  }

  return null;
}
