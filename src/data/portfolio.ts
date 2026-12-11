export interface ExperienceItem {
  company: string;
  monogram: string;
  badgeBg: string;
  badgeFg: string;
  role: string;
  mode: string;
  period: string;
  location: string;
  summary: string;
  stack: string[];
  highlights: string[];
}

export interface StackGroup {
  label: string;
  items: string[];
}

export const PORTFOLIO = {
  name: "Alex Rivera",
  monogram: "AR",
  role: "Senior Full-Stack & Design Engineer",
  headlineLead: "I build fast, resilient web products",
  headlineRest: "with obsessive attention to craft.",
  headline: "I build fast, resilient web products with obsessive attention to craft.",
  bio: "Software engineer working across distributed backends, TypeScript architectures, and tactile interfaces. Currently open to senior full-stack and product engineering roles.",
  about: [
    "Over the past six years I've built developer tools, real-time collaborative apps, and design systems used by hundreds of thousands of engineers. I care deeply about the details users feel before they consciously notice them: sub-100ms interactions, predictable state machines, and zero-layout-shift interfaces.",
    "When I'm not shipping product, I write about TypeScript architecture, browser rendering internals, and minimalist interface design.",
  ],
  availability: {
    active: true,
    label: "Available for full-time roles",
  },
  location: "San Francisco, CA",
  email: "hello@alexrivera.dev",
  githubUsername: "torvalds",
  siteUrl: "https://alexrivera.dev",
  socials: [
    { label: "GitHub", href: "https://github.com/alexrivera" },
    { label: "LinkedIn", href: "https://linkedin.com/in/alexrivera" },
    { label: "X", href: "https://x.com/alexrivera" },
  ],
  experience: [
    {
      company: "Northstar Cloud",
      monogram: "NS",
      badgeBg: "#fafafa",
      badgeFg: "#111111",
      role: "Senior Product Engineer",
      mode: "Remote",
      period: "2024 — Now",
      location: "San Francisco, CA",
      summary:
        "Led architecture and UI engineering for the real-time observability & deployment pipeline.",
      stack: ["Next.js", "TypeScript", "ClickHouse", "WebSockets"],
      highlights: [
        "Reduced dashboard p95 interaction latency from 310ms to 48ms via WebSocket log streaming and virtualized rows.",
        "Designed and shipped an accessible component primitive library adopted across 14 internal product surfaces.",
        "Cut CI preview build times by 38% via incremental Turborepo caching and edge artifact routing.",
        "Implemented OpenTelemetry trace waterfalls with zero main-thread layout thrash under 10k-line bursts.",
      ],
    },
    {
      company: "Kinetix Studio",
      monogram: "KX",
      badgeBg: "#3b5bfd",
      badgeFg: "#ffffff",
      role: "Full-Stack Software Engineer",
      mode: "Full-time",
      period: "2022 — 2024",
      location: "San Francisco, CA",
      summary:
        "Built collaborative issue-tracking workflows and an offline-first sync layer.",
      stack: ["React", "TypeScript", "PostgreSQL", "IndexedDB"],
      highlights: [
        "Implemented optimistic mutation queues backed by IndexedDB, eliminating perceived latency on 94% of user actions.",
        "Built end-to-end TypeScript RPC contracts with zero-downtime Postgres schema migrations.",
        "Partnered directly with design to polish keyboard navigation, focus management, and spring micro-interactions.",
      ],
    },
    {
      company: "Ledgerflow",
      monogram: "LF",
      badgeBg: "#1f9d55",
      badgeFg: "#ffffff",
      role: "Software Engineer",
      mode: "Full-time",
      period: "2020 — 2022",
      location: "New York, NY",
      summary:
        "Developed merchant payout dashboards, webhook inspectors, and automated reconciliation tools.",
      stack: ["TypeScript", "Node.js", "Redis", "Tailwind"],
      highlights: [
        "Shipped a real-time webhook debugger handling 4M+ daily events with syntax-highlighted payload diffing.",
        "Improved Lighthouse performance score from 71 to 99 across core merchant-facing routes.",
      ],
    },
  ] satisfies ExperienceItem[],
  stack: [
    {
      label: "Languages",
      items: ["TypeScript", "JavaScript", "Rust", "SQL", "HTML / CSS"],
    },
    {
      label: "Frontend & UI",
      items: ["Next.js", "React", "Tailwind CSS", "Motion", "Base UI"],
    },
    {
      label: "Backend & Data",
      items: ["Node.js", "PostgreSQL", "Redis", "WebSockets", "ClickHouse"],
    },
    {
      label: "Infrastructure",
      items: ["Cloudflare Workers", "Vercel", "Docker", "GitHub Actions", "OpenTelemetry"],
    },
  ] satisfies StackGroup[],
  education: {
    school: "University of California, Berkeley",
    monogram: "UC",
    degree: "B.S. in Electrical Engineering & Computer Sciences",
    location: "Berkeley, CA",
    period: "2016 — 2020",
  },
} as const;
