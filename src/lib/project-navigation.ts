import type { ProjectCategory } from "./projects";

export type ProjectOriginPath = "/" | "/projects";
export type ProjectFilter = "All" | ProjectCategory;

export interface ProjectOriginRecord {
  stage: "origin";
  path: ProjectOriginPath;
  scrollY: number;
  filter?: ProjectFilter;
  slug: string;
}

export interface ProjectReturnRecord {
  stage: "return";
  path: ProjectOriginPath;
  scrollY: number;
  filter?: ProjectFilter;
}

type StoredNavRecord = ProjectOriginRecord | ProjectReturnRecord;

const STORAGE_KEY = "portfolio:project-nav";
const ALLOWED_ORIGINS = new Set<string>(["/", "/projects"]);
const ALLOWED_FILTERS = new Set<string>(["All", "Systems", "Full-Stack"]);

// Distinguishes a hard reload on /projects/[slug] from an SPA navigation after reloading / or /projects.
let hasNavigatedInSpa = false;

export function isValidOriginPath(value: unknown): value is ProjectOriginPath {
  return typeof value === "string" && ALLOWED_ORIGINS.has(value);
}

function isValidProjectFilter(value: unknown): value is ProjectFilter {
  return typeof value === "string" && ALLOWED_FILTERS.has(value);
}

function readRecord(): Partial<StoredNavRecord> | null {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as Partial<StoredNavRecord>) : null;
  } catch {
    return null;
  }
}

function writeRecord(record: StoredNavRecord): void {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(record));
  } catch {
    // Ignore storage errors in restricted browsing modes.
  }
}

export function clearProjectNavigation(): void {
  try {
    sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore storage errors.
  }
}

export function saveProjectOrigin(
  origin: Omit<ProjectOriginRecord, "stage">,
): void {
  if (!isValidOriginPath(origin.path)) return;
  hasNavigatedInSpa = true;
  writeRecord({
    stage: "origin",
    path: origin.path,
    scrollY: Math.max(0, Math.round(origin.scrollY)),
    filter: isValidProjectFilter(origin.filter) ? origin.filter : undefined,
    slug: origin.slug,
  });
}

export function readProjectOrigin(slug: string): ProjectOriginRecord | null {
  const nav = performance.getEntriesByType?.("navigation")[0] as
    | PerformanceNavigationTiming
    | undefined;
  if (!hasNavigatedInSpa && nav?.type === "reload") {
    clearProjectNavigation();
    return null;
  }

  const parsed = readRecord();
  if (
    !parsed ||
    parsed.stage !== "origin" ||
    !isValidOriginPath(parsed.path) ||
    parsed.slug !== slug ||
    typeof parsed.scrollY !== "number" ||
    !Number.isFinite(parsed.scrollY)
  ) {
    return null;
  }
  return {
    stage: "origin",
    path: parsed.path,
    scrollY: Math.max(0, parsed.scrollY),
    filter: isValidProjectFilter(parsed.filter) ? parsed.filter : undefined,
    slug: parsed.slug,
  };
}

export function markProjectReturn(origin: ProjectOriginRecord): void {
  hasNavigatedInSpa = true;
  writeRecord({
    stage: "return",
    path: origin.path,
    scrollY: origin.scrollY,
    filter: origin.filter,
  });
}

export function consumeProjectReturn(
  pathname: string,
): ProjectReturnRecord | null {
  if (!isValidOriginPath(pathname)) return null;
  const parsed = readRecord();
  if (
    !parsed ||
    parsed.stage !== "return" ||
    parsed.path !== pathname ||
    typeof parsed.scrollY !== "number" ||
    !Number.isFinite(parsed.scrollY)
  ) {
    return null;
  }
  clearProjectNavigation();
  return {
    stage: "return",
    path: parsed.path,
    scrollY: Math.max(0, parsed.scrollY),
    filter: isValidProjectFilter(parsed.filter) ? parsed.filter : undefined,
  };
}
