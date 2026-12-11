import fs from "node:fs";
import path from "node:path";
import matter from "gray-matter";

const PROJECTS_DIR = path.join(process.cwd(), "src", "content", "projects");

export type ProjectCategory = "Full-Stack" | "Design Engineering" | "Systems";

export interface ProjectMeta {
  slug: string;
  title: string;
  tagline: string;
  year: string;
  role: string;
  category: ProjectCategory;
  featured: boolean;
  order: number;
  stack: string[];
  metrics: { label: string; value: string }[];
  image: string;
  liveUrl?: string;
  repoUrl?: string;
}

export interface Project extends ProjectMeta {
  content: string;
}

function normalizeMetrics(raw: unknown): { label: string; value: string }[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((item) => {
    if (typeof item === "string") {
      return { label: "Highlight", value: item };
    }
    const obj = item as { label?: string; value?: string };
    return {
      label: String(obj.label ?? ""),
      value: String(obj.value ?? ""),
    };
  });
}

function normalizeCategory(raw: unknown, slug: string): ProjectCategory {
  if (
    raw === "Full-Stack" ||
    raw === "Design Engineering" ||
    raw === "Systems"
  ) {
    return raw;
  }
  if (slug.includes("ui")) return "Design Engineering";
  if (slug.includes("cli") || slug.includes("sync")) return "Systems";
  return "Full-Stack";
}

function parseProject(slug: string, raw: string): Project {
  const { data, content } = matter(raw);
  return {
    slug,
    title: String(data.title ?? slug),
    tagline: String(data.tagline ?? data.summary ?? ""),
    year: String(data.year ?? ""),
    role: String(data.role ?? ""),
    category: normalizeCategory(data.category, slug),
    featured: Boolean(data.featured ?? false),
    order: Number(data.order ?? 99),
    stack: Array.isArray(data.stack) ? data.stack.map(String) : [],
    metrics: normalizeMetrics(data.metrics),
    image: String(data.image ?? "/images/projects/pulse-telemetry.svg"),
    liveUrl: data.liveUrl ? String(data.liveUrl) : undefined,
    repoUrl: data.repoUrl ? String(data.repoUrl) : undefined,
    content,
  };
}

export function getAllProjects(): ProjectMeta[] {
  if (!fs.existsSync(PROJECTS_DIR)) return [];

  return fs
    .readdirSync(PROJECTS_DIR)
    .filter((file) => file.endsWith(".mdx"))
    .map((file) => {
      const slug = file.replace(/\.mdx$/, "");
      const raw = fs.readFileSync(path.join(PROJECTS_DIR, file), "utf8");
      const { content: _content, ...meta } = parseProject(slug, raw);
      void _content;
      return meta;
    })
    .sort((a, b) => a.order - b.order);
}

export function getProjectBySlug(slug: string): Project | null {
  const filePath = path.join(PROJECTS_DIR, `${slug}.mdx`);
  if (!fs.existsSync(filePath)) return null;

  const raw = fs.readFileSync(filePath, "utf8");
  return parseProject(slug, raw);
}
