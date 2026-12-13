<div align="center">
  <a href="https://ravirraj.dev">
    <img src="docs/assets/masthead.svg" alt="Raviraj Patil — Software developer. I like understanding how things work. So I build them myself." width="100%" />
  </a>
</div>

<p align="center">
  <a href="https://ravirraj.dev"><strong>ravirraj.dev</strong></a>
  &nbsp;·&nbsp;
  <a href="#preview">Preview</a>
  &nbsp;·&nbsp;
  <a href="#explore">Explore</a>
  &nbsp;·&nbsp;
  <a href="#behind-the-interface">Engineering</a>
  &nbsp;·&nbsp;
  <a href="#architecture">Architecture</a>
  &nbsp;·&nbsp;
  <a href="#local-development">Run locally</a>
</p>

This is the source code for my personal portfolio at **[ravirraj.dev](https://ravirraj.dev)**.

I built it to share my backend and full-stack projects, document my open-source pull requests, and give visitors two ways to explore my work: a minimal web interface with a grounded AI assistant, and a terminal portfolio over SSH.

<p>
  <img src="https://img.shields.io/badge/Next.js-151518?style=flat-square&logo=nextdotjs&logoColor=f4f4f6" alt="Next.js" />
  <img src="https://img.shields.io/badge/TypeScript-151518?style=flat-square&logo=typescript&logoColor=f4f4f6" alt="TypeScript" />
  <img src="https://img.shields.io/badge/React-151518?style=flat-square&logo=react&logoColor=f4f4f6" alt="React" />
  <img src="https://img.shields.io/badge/Tailwind_CSS-151518?style=flat-square&logo=tailwindcss&logoColor=f4f4f6" alt="Tailwind CSS" />
</p>

```bash
ssh -p 29675 ssh.ravirraj.dev
```

## Preview

<p align="center">
  <a href="https://ravirraj.dev">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="docs/assets/preview-desktop-dark.png" />
      <source media="(prefers-color-scheme: light)" srcset="docs/assets/preview-desktop-light.png" />
      <img src="docs/assets/preview-desktop-dark.png" alt="Desktop preview of ravirraj.dev showing the Thorfinn mascot, headline, navigation links, and SSH command strip" width="100%" />
    </picture>
  </a>
</p>

<table>
  <tr>
    <td width="64%" valign="top">
      <img src="docs/assets/preview-assistant.png" alt="Floating AI portfolio assistant answering a project overview question with numbered GitHub repository citations" width="100%" />
      <br />
      <sub><strong>Floating AI Assistant</strong> — Streams grounded answers with deduplicated repository and PR citations.</sub>
    </td>
    <td width="36%" valign="top">
      <img src="docs/assets/preview-mobile.png" alt="Mobile layout of ravirraj.dev at 390px width showing the hero and open-source contributions" width="100%" />
      <br />
      <sub><strong>Mobile (390px)</strong> — Single-column layout with full-height assistant drawer.</sub>
    </td>
  </tr>
</table>

<details>
  <summary>Case study view — EchoID project page</summary>
  <br />
  <img src="docs/assets/preview-project-echoid.png" alt="EchoID project case study page showing hash lookup latency, test index size, and technical overview" width="100%" />
</details>

## Explore

- **Projects & case studies** — Deep dives into systems I built from scratch: **EchoID** (Go audio fingerprinting), **InkRush** (Go + React multiplayer drawing), **Terminal Chat / Shat** (E2EE TCP chat), and **Anatomy** (TypeScript/JavaScript dependency mapper).
- **Open-source contributions** — Merged pull requests to **answerLoops** and **Oxynote**, presented in a GitHub-inspired PR list with direct links.
- **Interactive details** — A pointer-tracking sprite mascot (`Thorfinn`), a daily Lichess chess puzzle powered by `chess.js` (with bundled offline fallback puzzles), and a floating AI guide that responds in English or Roman-script Hinglish.
- **SSH portfolio** — A separately hosted Go application ([ravirraj/ssh-portfolio](https://github.com/ravirraj/ssh-portfolio)) using the terminal command above.

## Behind the interface

- **Single source of truth for portfolio data** — To avoid duplicating project details and PR links, profile data lives in [`src/data/portfolio.ts`](src/data/portfolio.ts) and case studies are authored as MDX files under [`src/content/projects/`](src/content/projects/).
- **Motion that respects user preferences** — Subtle CSS reveal transitions, View Transitions blur theme switching, and pointer-driven mascot sprites stay lightweight and honor `prefers-reduced-motion` and 44px mobile touch targets.
- **Accurate search across exact terms and natural language** — The assistant uses hybrid retrieval: it indexes 15 public documents into 55 deterministic chunks, combining BM25 lexical search with dense semantic search via Reciprocal Rank Fusion (RRF) and scope-aware filtering.
- **Serverless-friendly embeddings without ONNX bloat** — Local development supports on-device embeddings, while production relies on precomputed hosted embedding vectors so Docker and serverless bundles stay free of ONNX runtime dependencies.
- **Resilient streaming & human-readable citations** — Answers stream over SSE using a default provider failover order (`Groq` → `Gemini` → deterministic fallback, overridable per deployment). Citations are validated against retrieved sources and displayed as deduplicated, numbered references (`[1]`, `[2]`) linking directly to GitHub repos and PRs.
- **Shared quota protection & SSH integration** — To protect free-tier API budgets across stateless instances, the chat endpoint uses atomic Redis Lua rate limiting (concurrency leases, burst/minute caps, and global budgets) and fails closed in production when Redis is unavailable. The same backend authenticates requests from [`ravirraj/ssh-portfolio`](https://github.com/ravirraj/ssh-portfolio) via constant-time Bearer API-key verification and session IDs.

## Architecture

<p align="center">
  <img src="docs/assets/architecture.svg" alt="Architecture diagram showing the Next.js web portfolio, floating AI panel, Upstash Redis Lua rate limiter, hybrid BM25 and dense retrieval, provider failover, and separate Go SSH portfolio" width="100%" />
</p>

## Local development

**Prerequisites:** Node.js `>= 20` (tested on `v24.21.0`) and `pnpm@12.5.1` (`corepack enable`).

```bash
pnpm install --frozen-lockfile
cp .env.example .env.local
pnpm dev
```

Open [http://localhost:3000](http://localhost:3000). The website, project pages, chess puzzle, and deterministic assistant fallback work without API keys. Add provider and Redis credentials in `.env.local` for live AI answers and distributed rate limiting.

### Verification commands

```bash
pnpm assistant:test   # Run assistant unit, integration, and security tests
npx tsc --noEmit      # TypeScript typecheck
pnpm lint             # ESLint
pnpm build            # Production Next.js standalone build
```

For Docker self-hosting (`compose.yaml`), exact model & embedding configuration, knowledge index regeneration, environment variable tables, and security internals, see **[assistant/README.md](assistant/README.md)** and **[.env.example](.env.example)**.
