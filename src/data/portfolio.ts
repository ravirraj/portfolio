export interface PullRequestItem {
  number: number;
  title: string;
  url: string;
  mergedAt: string;
  description: string;
}

export interface ContributionItem {
  company: string;
  logoUrl: string;
  repoUrl: string;
  role: string;
  period: string;
  productSummary: string;
  stack: string[];
  prs: PullRequestItem[];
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
      logoUrl: "https://avatars.githubusercontent.com/u/296853550?v=4",
      repoUrl: "https://github.com/answerLoops/answerLoops",
      role: "Open Source Contributor",
      period: "Nov — Dec 2026",
      productSummary:
        "AI-powered community Q&A and support platform connecting Discord, GitHub, and Slack.",
      stack: ["TypeScript", "Next.js", "PostgreSQL"],
      prs: [
        {
          number: 745,
          title: "feat: add GitHub as a sign-in method",
          url: "https://github.com/answerLoops/answerLoops/pull/745",
          mergedAt: "Dec 2, 2026",
          description:
            "Added GitHub OAuth sign-in alongside Google, gated on environment credentials and requiring a verified primary GitHub email before resolving or creating an account.",
        },
        {
          number: 701,
          title: "feat: add activity channel breakdown and ticket channel filter",
          url: "https://github.com/answerLoops/answerLoops/pull/701",
          mergedAt: "Nov 24, 2026",
          description:
            "Added channel breakdown chips to the dashboard Activity panel and a matching channel filter on the tickets view so teams can jump straight to unseen replies by source.",
        },
        {
          number: 653,
          title: "feat: add Mark all as seen to dashboard Activity panel",
          url: "https://github.com/answerLoops/answerLoops/pull/653",
          mergedAt: "Nov 22, 2026",
          description:
            "Built a transactional PostgreSQL bulk action with inline confirmation, Escape/focus handling, and duplicate-submit protection to mark unseen tickets as seen without dropping newer replies.",
        },
        {
          number: 637,
          title: "fix: collapse dashboard Activity panel by default",
          url: "https://github.com/answerLoops/answerLoops/pull/637",
          mergedAt: "Nov 20, 2026",
          description:
            "Updated the dashboard Activity panel to start collapsed while keeping the unseen count visible, revealing a five-ticket preview on demand without extra fetches.",
        },
      ],
    },
    {
      company: "Oxynote",
      logoUrl: "https://avatars.githubusercontent.com/u/224791987?v=4",
      repoUrl: "https://github.com/oxynote/oxynote",
      role: "Open Source Contributor",
      period: "Dec 2026",
      productSummary:
        "Open-source technical wiki connected directly to the systems it documents.",
      stack: ["Go", "WebSockets", "Session Auth"],
      prs: [
        {
          number: 605,
          title:
            "fix(auth-realtime): revalidate sessions before handling realtime messages",
          url: "https://github.com/oxynote/oxynote/pull/605",
          mergedAt: "Dec 10, 2026",
          description:
            "Revalidated realtime WebSocket sessions when their stored expiry is reached so expired sessions cannot continue modifying documents, updating connection context on renewal without extending lifetime.",
        },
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
