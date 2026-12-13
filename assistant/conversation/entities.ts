import { PORTFOLIO } from "../../src/data/portfolio.ts";

export interface CanonicalEntity {
  label: string;
  kind: "project" | "contribution";
  aliases: string[];
  matchRe: RegExp;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function buildAliasRegex(aliases: string[]): RegExp {
  const parts = aliases.map((a) => escapeRegExp(a).replace(/\s+/g, "\\s+"));
  return new RegExp(`\\b(${parts.join("|")})\\b`, "i");
}

// Featured personal projects (with verified repo aliases like Shat -> Terminal Chat).
const FEATURED_PROJECT_ENTITIES: CanonicalEntity[] = [
  {
    label: "EchoID",
    kind: "project",
    aliases: ["EchoID"],
    matchRe: buildAliasRegex(["echoid"]),
  },
  {
    label: "InkRush",
    kind: "project",
    aliases: ["InkRush"],
    matchRe: buildAliasRegex(["inkrush"]),
  },
  {
    label: "Terminal Chat",
    kind: "project",
    aliases: ["Terminal Chat", "Shat"],
    matchRe: buildAliasRegex(["terminal chat", "shat"]),
  },
  {
    label: "Anatomy",
    kind: "project",
    aliases: ["Anatomy"],
    matchRe: buildAliasRegex(["anatomy"]),
  },
  {
    label: "SSH Portfolio",
    kind: "project",
    aliases: ["SSH Portfolio", "SSH Terminal Portfolio", "ssh-portfolio", "tui-portfolio", "tui-portfoilo", "Asteroid Field"],
    matchRe: buildAliasRegex([
      "ssh portfolio",
      "ssh terminal portfolio",
      "ssh-portfolio",
      "tui-portfolio",
      "tui-portfoilo",
      "asteroid field",
    ]),
  },
];

// Open-source contribution entities derived directly from `src/data/portfolio.ts`.
const CONTRIBUTION_ENTITIES: CanonicalEntity[] = PORTFOLIO.contributions.map(
  (c) => ({
    label: c.company,
    kind: "contribution" as const,
    aliases: [c.company],
    matchRe: buildAliasRegex([c.company]),
  }),
);

/** Single canonical list of portfolio entities across intent, rewrite, and fast-path. */
export const KNOWN_ENTITIES: readonly CanonicalEntity[] = [
  ...FEATURED_PROJECT_ENTITIES,
  ...CONTRIBUTION_ENTITIES,
];

const PR_REF_RE = /\bpr\s*#?\d{2,5}\b|#\d{2,5}\b/i;

export function findMentionedEntities(text: string): CanonicalEntity[] {
  return KNOWN_ENTITIES.filter((e) => e.matchRe.test(text));
}

export function mentionsAnyEntity(text: string): boolean {
  return KNOWN_ENTITIES.some((e) => e.matchRe.test(text));
}

export function mentionsPersonalProject(text: string): boolean {
  return FEATURED_PROJECT_ENTITIES.some((e) => e.matchRe.test(text));
}

export function mentionsContribution(text: string): boolean {
  return (
    CONTRIBUTION_ENTITIES.some((e) => e.matchRe.test(text)) ||
    PR_REF_RE.test(text)
  );
}
