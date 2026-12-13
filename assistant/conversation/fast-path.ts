import { PORTFOLIO } from "../../src/data/portfolio.ts";
import type { ValidatedCitation } from "../generation/citations.ts";
import type { KnowledgeChunk } from "../ingestion/schema.ts";
import { mentionsAnyEntity } from "./entities.ts";
import type { ResponseLanguage } from "./language.ts";

export interface FastPathMatch {
  answer: string;
  sources: ValidatedCitation[];
  relatedProjects: string[];
  suggestedFollowUps: string[];
}

const EXPLANATORY_RE =
  /\b(how|why|explain|compare|difference|difficult|challenge|architecture|problem|implement|work|works|built|did he build|kaise|kyun|kyu|samjhao)\b/i;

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
  language: ResponseLanguage = "en",
): FastPathMatch | null {
  if (hasHistory) return null;
  const trimmed = query.trim();
  if (!trimmed || EXPLANATORY_RE.test(trimmed)) return null;

  const lower = trimmed.toLowerCase();
  const isHinglish = language === "hinglish";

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
          answer: isHinglish
            ? `**${contrib.company}** mein Raviraj ne **PR #${pr.number}: ${pr.title}** ship kiya tha (merged ${pr.mergedAt}). ${pr.description}`
            : `In **${contrib.company}**, Raviraj shipped **PR #${pr.number}: ${pr.title}** (merged ${pr.mergedAt}). ${pr.description}`,
          sources,
          relatedProjects: [contrib.company],
          suggestedFollowUps: isHinglish
            ? [`Raviraj ne ${contrib.company} mein aur kaunse PRs kiye hain?`]
            : [`What other PRs did Raviraj ship in ${contrib.company}?`],
        };
      }
    }
  }

  // 2. Resume link (skip fast-path if visitor also asks for GitHub/LinkedIn/other info)
  if (
    /\b(resume|résumé|cv)\b/i.test(lower) &&
    !/\b(github|linkedin|email|contact)\b/i.test(lower) &&
    /\b(link|url|where|view|see|download|get|share|find|kahan|bhejo|dikhao|de)\b/i.test(
      lower,
    )
  ) {
    const sources = findChunkCitation(
      chunks,
      (c) => c.parentDocumentId === "profile-raviraj-patil",
      "/resume",
    );
    return {
      answer: isHinglish
        ? `Raviraj Patil ka résumé aap yahan dekh sakte ho: [/resume](/resume) (${PORTFOLIO.siteUrl}/resume).`
        : `You can view Raviraj Patil's résumé directly on his portfolio at [/resume](/resume) (${PORTFOLIO.siteUrl}/resume).`,
      sources,
      relatedProjects: [],
      suggestedFollowUps: isHinglish
        ? [
            "Raviraj ka tech stack kya hai?",
            "Raviraj ke open-source contributions kya hain?",
          ]
        : [
            "What is Raviraj's technical stack?",
            "What open-source contributions has he made?",
          ],
    };
  }

  // 3. Direct social / contact links (only when no specific project is named)
  if (
    !mentionsAnyEntity(lower) &&
    /\b(github|linkedin|email|contact)\b/i.test(lower) &&
    /\b(link|url|profile|address|reach|what is|where|share|handle|kya hai|batao|bhejo|kahan)\b/i.test(
      lower,
    )
  ) {
    const github = PORTFOLIO.socials.find((s) => s.label === "GitHub")?.href;
    const linkedin = PORTFOLIO.socials.find((s) => s.label === "LinkedIn")?.href;
    const wantsResume = /\b(resume|résumé|cv)\b/i.test(lower);
    const sources = findChunkCitation(
      chunks,
      (c) => c.parentDocumentId === "profile-raviraj-patil",
      wantsResume ? "/resume" : PORTFOLIO.siteUrl,
    );
    const resumeLineEn = wantsResume
      ? `\n- **Résumé**: [/resume](/resume) (${PORTFOLIO.siteUrl}/resume)`
      : "";
    const resumeLineHi = wantsResume
      ? `\n- **Résumé**: [/resume](/resume) (${PORTFOLIO.siteUrl}/resume)`
      : "";
    return {
      answer: isHinglish
        ? `Raviraj Patil se aap yahan contact kar sakte ho:${resumeLineHi}\n- **GitHub**: ${github}\n- **LinkedIn**: ${linkedin}\n- **Email**: ${PORTFOLIO.email}`
        : `You can reach Raviraj Patil via:${resumeLineEn}\n- **GitHub**: ${github}\n- **LinkedIn**: ${linkedin}\n- **Email**: ${PORTFOLIO.email}`,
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
      (c) => c.parentDocumentId === "education-sppu",
      "/resume",
    );
    return {
      answer: isHinglish
        ? `Raviraj Patil Savitribai Phule Pune University se Computer Engineering kar raha hai (**Expected graduation: 2027**, **Sem 6 SGPA: 9.4/10**, ${PORTFOLIO.location}). Availability: **${PORTFOLIO.availability.label}**.`
        : `Raviraj Patil is a Computer Engineering undergraduate at Savitribai Phule Pune University (**Expected graduation: 2027**, **SGPA 9.4/10 in Sem 6**) in ${PORTFOLIO.location}. Availability: **${PORTFOLIO.availability.label}**.`,
      sources,
      relatedProjects: [],
      suggestedFollowUps: isHinglish
        ? ["Raviraj ne kaunse backend systems banaye hain?"]
        : ["What backend systems has he built?"],
    };
  }

  return null;
}
