export interface ContributionItem {
  company: string;
  monogram: string;
  badgeBg?: string;
  badgeFg?: string;
  active?: boolean;
  role: string;
  mode: string;
  period: string;
  location: string;
  summary: string;
  stack: string[];
  highlights: string[];
  url?: string;
}

export interface StackGroup {
  label: string;
  items: string[];
}

export const PORTFOLIO = {
  name: "Raviraj Patil",
  monogram: "RP",
  role: "Computer Engineering Undergrad · Full-Stack & Systems",
  headlineLead: "I build fast backends, real-time apps,",
  headlineRest: "and clean web interfaces.",
  bio: "Computer Engineering student in Pune (Expected 2027) building concurrent Go systems, TypeScript web apps, and contributing to open source.",
  about: [
    "I'm a Computer Engineering undergraduate at Savitribai Phule Pune University (SGPA 9.4/10 in Sem 6) focused on backend systems in Go and full-stack web products with TypeScript, Next.js, and PostgreSQL.",
    "I actively contribute to open source (merged PRs #637, #653, #745 on answerLoops) and enjoy building things from first principles—like audio fingerprinting engines, multiplayer WebSocket servers, and encrypted TCP chat.",
  ],
  availability: {
    active: true,
    label: "Open to internships & full-time roles",
  },
  location: "Pune, Maharashtra",
  email: "ravirrajpatil@gmail.com",
  githubUsername: "ravirraj",
  siteUrl: "https://ravirraj.dev",
  socials: [
    { label: "GitHub", href: "https://github.com/ravirraj" },
    { label: "LinkedIn", href: "https://linkedin.com/in/ravirraj" },
  ],
  contributions: [
    {
      company: "answerLoops",
      monogram: "AL",
      active: false,
      role: "Open Source Contributor",
      mode: "Merged PRs: #637, #653, #745",
      period: "Nov — Dec 2026",
      location: "AI Customer Support Platform",
      summary:
        "Shipped authentication, transactional bulk ticket actions, and accessible dashboard previews.",
      stack: ["TypeScript", "Next.js", "PostgreSQL"],
      url: "https://github.com/ravirraj",
      highlights: [
        "Implemented GitHub sign-in with verified email checks alongside Google; now live on answerLoops.",
        "Built a bulk action to mark tickets as seen without losing new replies, using PostgreSQL transactions.",
        "Added a five-ticket dashboard preview with accessible controls and wrote automated auth & PostgreSQL regression tests.",
      ],
    },
  ] satisfies ContributionItem[],
  stack: [
    {
      label: "Languages",
      items: ["Go", "JavaScript", "TypeScript", "SQL"],
    },
    {
      label: "Frontend",
      items: ["React", "Next.js", "HTML", "CSS", "Tailwind CSS"],
    },
    {
      label: "Backend",
      items: ["Node.js", "Express.js", "Gin", "REST APIs", "WebSockets"],
    },
    {
      label: "Databases & Tools",
      items: ["PostgreSQL", "MongoDB", "SQLite", "Docker", "Linux", "Git"],
    },
  ] satisfies StackGroup[],
  education: {
    school: "CAYMET's Siddhant College of Engineering, Sudumbare",
    monogram: "SPPU",
    degree:
      "B.E. in Computer Engineering · Avg SGPA 8.0/10 (Sem 6: 9.4/10)",
    location: "Savitribai Phule Pune University",
    period: "Expected 2027",
  },
  leadership: {
    title: "Technical In-Charge, College TechFest",
    detail: "Coordinated coding competitions and technical workshops.",
  },
} as const;
