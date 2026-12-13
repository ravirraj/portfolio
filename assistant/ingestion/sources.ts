import fs from "node:fs";
import path from "node:path";
import matter from "gray-matter";
import { PORTFOLIO } from "../../src/data/portfolio.ts";
import { normalizeMarkdownSource, sha256 } from "./normalize.ts";
import {
  validateSourceDocument,
  type DocumentCategory,
  type SourceDocument,
  type VerificationStatus,
} from "./schema.ts";

const SENSITIVE_PATTERNS = [
  /\.env/i,
  /credentials/i,
  /secrets?/i,
  /\.pem$/i,
  /\.key$/i,
  /config\.local/i,
  /\.git(\/|\\)/i,
  /node_modules(\/|\\)/i,
  /\.next(\/|\\)/i,
  /\.system_generated/i,
  /\.impeccable/i,
];

const ALLOWLISTED_KNOWLEDGE_FILES = [
  "assistant/knowledge/projects/anatomy.md",
  "assistant/knowledge/projects/echoid-notes.md",
  "assistant/knowledge/projects/inkrush-notes.md",
  "assistant/knowledge/projects/shat-notes.md",
  "assistant/knowledge/projects/ssh-portfolio.md",
  "assistant/knowledge/contributions-detail.md",
  "assistant/knowledge/engineering-decisions.md",
] as const;

const ALLOWLISTED_MDX_FILES = [
  "src/content/projects/echoid.mdx",
  "src/content/projects/inkrush.mdx",
  "src/content/projects/terminal-chat.mdx",
] as const;

export function isAllowedSourcePath(relPath: string): boolean {
  const normalized = relPath.replace(/\\/g, "/").replace(/^\.\//, "");
  if (normalized.includes("..") || path.isAbsolute(relPath)) {
    return false;
  }
  if (SENSITIVE_PATTERNS.some((re) => re.test(normalized))) {
    return false;
  }
  if (normalized === "src/data/portfolio.ts") return true;
  if (
    (ALLOWLISTED_MDX_FILES as readonly string[]).includes(normalized) ||
    (ALLOWLISTED_KNOWLEDGE_FILES as readonly string[]).includes(normalized)
  ) {
    return true;
  }
  return false;
}

function resolveSafeRepoFile(rootDir: string, relPath: string): string | null {
  const absPath = path.resolve(rootDir, relPath);
  if (!fs.existsSync(absPath)) return null;
  const realRoot = fs.realpathSync(rootDir);
  const realFile = fs.realpathSync(absPath);
  const rootPrefix = realRoot.endsWith(path.sep)
    ? realRoot
    : realRoot + path.sep;
  if (!realFile.startsWith(rootPrefix)) {
    throw new Error(`Symlink or path escape blocked: ${relPath}`);
  }
  return realFile;
}

function makeDoc(
  params: Omit<SourceDocument, "contentHash">,
): SourceDocument {
  const normalizedContent = normalizeMarkdownSource(params.content);
  const doc: SourceDocument = {
    ...params,
    content: normalizedContent,
    contentHash: sha256(
      JSON.stringify({
        id: params.id,
        title: params.title,
        category: params.category,
        content: normalizedContent,
        sourceUrl: params.sourceUrl,
        technologies: params.technologies,
      }),
    ),
  };
  validateSourceDocument(doc);
  return doc;
}

/**
 * Generates authoritative documents directly from `src/data/portfolio.ts`
 * so updates to profile, skills, availability, or PRs propagate automatically.
 */
export function buildPortfolioConfigDocuments(): SourceDocument[] {
  const docs: SourceDocument[] = [];

  const profileMd = [
    `# ${PORTFOLIO.name}`,
    "",
    `${PORTFOLIO.role} based in ${PORTFOLIO.location}.`,
    "",
    `Availability: ${PORTFOLIO.availability.active ? PORTFOLIO.availability.label : "Not currently seeking new roles"}.`,
    "",
    `## Summary`,
    "",
    PORTFOLIO.bio,
    "",
    ...PORTFOLIO.about.map((p) => p),
    "",
    `## Public Links`,
    "",
    `- Website: ${PORTFOLIO.siteUrl}`,
    `- SSH Portfolio: ${PORTFOLIO.sshCommand}`,
    `- Résumé: ${PORTFOLIO.siteUrl}/resume`,
    `- Email: ${PORTFOLIO.email}`,
    ...PORTFOLIO.socials.map((s) => `- ${s.label}: ${s.href}`),
  ].join("\n");

  docs.push(
    makeDoc({
      id: "profile-raviraj-patil",
      title: `${PORTFOLIO.name} — Public Profile`,
      category: "profile",
      content: profileMd,
      sourceUrl: PORTFOLIO.siteUrl,
      sourcePath: "src/data/portfolio.ts",
      sourceType: "portfolio-config",
      technologies: ["Go", "TypeScript", "Next.js", "PostgreSQL"],
      verificationStatus: "verified",
    }),
  );

  const skillsMd = [
    `# Technical Skills`,
    "",
    ...PORTFOLIO.stack.flatMap((group) => [
      `## ${group.label}`,
      "",
      group.items.join(", "),
      "",
    ]),
  ].join("\n");

  docs.push(
    makeDoc({
      id: "skills-technical-stack",
      title: "Technical Skills & Stack",
      category: "skills",
      content: skillsMd,
      sourceUrl: `${PORTFOLIO.siteUrl}/#stack`,
      sourcePath: "src/data/portfolio.ts",
      sourceType: "portfolio-config",
      technologies: PORTFOLIO.stack.flatMap((g) => [...g.items]),
      verificationStatus: "verified",
    }),
  );

  const educationMd = [
    `# Education & Leadership`,
    "",
    `## ${PORTFOLIO.education.school}`,
    "",
    `${PORTFOLIO.education.degree} (${PORTFOLIO.education.location}, ${PORTFOLIO.education.period}).`,
    "",
    `## ${PORTFOLIO.leadership.title}`,
    "",
    PORTFOLIO.leadership.detail,
  ].join("\n");

  docs.push(
    makeDoc({
      id: "education-sppu",
      title: "Education & Leadership",
      category: "education",
      content: educationMd,
      sourceUrl: `${PORTFOLIO.siteUrl}/resume`,
      sourcePath: "src/data/portfolio.ts",
      sourceType: "portfolio-config",
      technologies: [],
      verificationStatus: "verified",
    }),
  );

  for (const contrib of PORTFOLIO.contributions) {
    const contribMd = [
      `# ${contrib.company} (${contrib.role}, ${contrib.period})`,
      "",
      contrib.productSummary,
      "",
      `Repository: ${contrib.repoUrl}`,
      `Stack: ${contrib.stack.join(", ")}`,
      "",
      ...contrib.prs.flatMap((pr) => [
        `## PR #${pr.number}: ${pr.title}`,
        "",
        `Status: Merged (${pr.mergedAt}) · URL: ${pr.url}`,
        "",
        pr.description,
        "",
      ]),
    ].join("\n");

    docs.push(
      makeDoc({
        id: `contribution-${contrib.company.toLowerCase()}`,
        title: `${contrib.company} Open Source Contributions`,
        category: "contribution",
        content: contribMd,
        sourceUrl: contrib.repoUrl,
        sourcePath: "src/data/portfolio.ts",
        sourceType: "github-verified",
        projectOrRepo: contrib.company,
        technologies: [...contrib.stack],
        verificationStatus: "verified",
      }),
    );
  }

  return docs;
}

export function loadAllowlistedMdxProjects(rootDir: string): SourceDocument[] {
  const docs: SourceDocument[] = [];

  for (const relPath of ALLOWLISTED_MDX_FILES) {
    if (!isAllowedSourcePath(relPath)) continue;
    const realPath = resolveSafeRepoFile(rootDir, relPath);
    if (!realPath) continue;

    const raw = fs.readFileSync(realPath, "utf8");
    const { data, content } = matter(raw);
    const slug = path.basename(relPath, ".mdx");
    const title = String(data.title ?? slug);
    const tagline = String(data.tagline ?? "");
    const stack = Array.isArray(data.stack) ? data.stack.map(String) : [];
    const metrics = Array.isArray(data.metrics)
      ? data.metrics.map(
          (m: { label?: string; value?: string }) =>
            `- ${m.label ?? "Metric"}: ${m.value ?? ""}`,
        )
      : [];

    const fullContent = [
      `# ${title} (${data.year ?? ""}, ${data.category ?? "Project"})`,
      "",
      tagline,
      "",
      ...(metrics.length > 0 ? [`## Key Metrics`, "", ...metrics, ""] : []),
      content.trim(),
    ].join("\n");

    docs.push(
      makeDoc({
        id: `project-${slug}`,
        title,
        category: "project",
        content: fullContent,
        sourceUrl: String(data.repoUrl ?? `${PORTFOLIO.siteUrl}/projects/${slug}`),
        sourcePath: relPath,
        sourceType: "project-mdx",
        projectOrRepo: title,
        technologies: stack,
        verificationStatus: "verified",
      }),
    );
  }

  return docs;
}

export function loadAllowlistedKnowledgeDocs(
  rootDir: string,
  extraPaths: string[] = [],
): SourceDocument[] {
  const docs: SourceDocument[] = [];
  const candidates = [...ALLOWLISTED_KNOWLEDGE_FILES, ...extraPaths];

  for (const relPath of candidates) {
    if (!isAllowedSourcePath(relPath)) {
      throw new Error(`Disallowed or sensitive source path blocked: ${relPath}`);
    }
    const realPath = resolveSafeRepoFile(rootDir, relPath);
    if (!realPath) continue;

    const raw = fs.readFileSync(realPath, "utf8");
    const { data, content } = matter(raw);
    if (!content.trim()) {
      throw new Error(`Empty knowledge document: ${relPath}`);
    }

    const id = String(
      data.id ?? path.basename(relPath, path.extname(relPath)),
    );
    const title = String(data.title ?? id);
    const category = (data.category ?? "project") as DocumentCategory;
    const verificationStatus = (data.verificationStatus ??
      "verified") as VerificationStatus;
    const technologies = Array.isArray(data.technologies)
      ? data.technologies.map(String)
      : [];

    docs.push(
      makeDoc({
        id,
        title,
        category,
        content,
        sourceUrl: String(data.sourceUrl ?? PORTFOLIO.siteUrl),
        sourcePath: relPath,
        sourceType: "curated-markdown",
        projectOrRepo: data.projectOrRepo
          ? String(data.projectOrRepo)
          : undefined,
        technologies,
        verificationStatus,
        lastUpdated: data.lastUpdated ? String(data.lastUpdated) : undefined,
      }),
    );
  }

  return docs;
}

export function discoverAllApprovedSources(rootDir: string): SourceDocument[] {
  return [
    ...buildPortfolioConfigDocuments(),
    ...loadAllowlistedMdxProjects(rootDir),
    ...loadAllowlistedKnowledgeDocs(rootDir),
  ];
}
