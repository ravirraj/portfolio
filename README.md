# Raviraj Patil — Developer Portfolio & AI Assistant

Personal portfolio website for **Raviraj Patil** (Computer Engineering undergraduate, full-stack & systems engineering), built with Next.js App Router, TypeScript, Tailwind CSS, and a grounded hybrid-RAG portfolio assistant.

Live site: [ravirraj.dev](https://ravirraj.dev)

---

## Features

- **Responsive Editorial Layout**: Centered 760px layout with Geist Sans & Geist Mono typography and light/dark theme switching (`next-themes`).
- **Project Case Studies**: Featured projects (**EchoID**, **InkRush**, **Terminal Chat**, **Anatomy**) authored in MDX (`src/content/projects/`) and curated knowledge docs.
- **Open-Source Contributions**: GitHub-inspired pull request breakdown for contributions to **answerLoops** and **Oxynote** (`src/data/portfolio.ts`).
- **Interactive Elements**:
  - **Daily Lichess Chess Puzzle**: Reconstructs positions from PGN via `chess.js` with local caching and bundled offline fallback puzzles.
  - **Thorfinn Mascot**: Pointer-tracking finite-state machine driving 3×3 transparent PNG sprite sheets (`requestAnimationFrame` + direct DOM `background-position` updates, respecting `prefers-reduced-motion`).
- **Floating AI Portfolio Assistant**: Monochrome chat panel with SSE streaming, deduplicated citations linking to exact GitHub repos and PRs, and English + Roman-script Hinglish support.

---

## AI Assistant Architecture

The assistant is a bounded, grounded retrieval-and-generation pipeline (not an autonomous agent):

1. **Curated Public Sources**: Ingests `src/data/portfolio.ts`, allowlisted project MDX files, and curated Markdown notes into deterministic heading-bounded chunks (`assistant/index/chunks.json`).
2. **Language & Scope Classification**: Detects English vs. Roman-script Hinglish from the original user message and classifies query scope (`personal_projects`, `open_source`, `portfolio_meta`, `experience_combined`, `skills`, `education`, `profile`, `general`) before retrieval.
3. **Factual Fast Paths**: Resolves direct PR number lookups, résumé links, contact handles, and graduation/SGPA queries directly from structured portfolio data.
4. **Hybrid Retrieval + RRF**: Combines BM25 lexical search with dense cosine similarity (local 384d MiniLM for dev; hosted 768d Gemini `gemini-embedding-001` for production) fused via Reciprocal Rank Fusion and adaptive context selection (`direct_lookup`, `hybrid`, `full_context`).
5. **Hosted Generation & Failover**: Streams responses via Groq (`openai/gpt-oss-120b`) with automatic failover to Gemini (`gemini-3.5-flash-lite`) and a deterministic local-evidence fallback.
6. **Citation Validation & Caching**: Strips ungrounded chunk IDs, resolves exact repo/PR URLs, deduplicates source chips, and caches non-streaming single-turn answers by corpus hash, prompt version, language, and scope.
7. **Distributed Quota & Kill Switch**: Enforces per-client concurrency leases, burst/minute limits, global hourly request budgets, and upstream provider-call budgets via atomic Upstash Redis Lua `EVAL` scripts, plus an `ASSISTANT_ENABLED` kill switch.

```mermaid
flowchart LR
  U["Visitor Message"] --> KS{"ASSISTANT_ENABLED?"}
  KS -- "false" --> R503["HTTP 503 Disabled"]
  KS -- "true" --> RL["Upstash Redis Lua Rate Limit & Lease"]
  RL -- "denied" --> R429["HTTP 429 Retry-After"]
  RL -- "allowed" --> FP{"Factual Fast Path?"}
  FP -- "hit" --> SSE["Validated Response / SSE"]
  FP -- "miss" --> RW["Language + Scope + Query Rewrite"]
  RW --> HY["Hybrid Retrieval (BM25 + Dense + RRF)"]
  HY --> GEN["Groq -> Gemini -> Local Fallback"]
  GEN --> CIT["Citation Validation & Deduplication"]
  CIT --> SSE
```

For detailed retrieval internals, evaluation fixtures, and security controls, see [assistant/README.md](assistant/README.md).

---

## Tech Stack

- **Frontend**: Next.js 16 (App Router, Turbopack), React 19, TypeScript, Tailwind CSS 4, `lucide-react`, `next-themes`, `chess.js`, `lenis`, `react-github-calendar`
- **Backend**: Next.js Route Handlers (SSE streaming), `gray-matter`, `next-mdx-remote`
- **AI & Retrieval**: Groq API, Google Gemini API (`gemini-embedding-001` & generation), custom BM25 + RRF hybrid retriever, `@huggingface/transformers` (local dev embeddings only)
- **Infrastructure**: Upstash Redis REST API (atomic Lua rate limiting), Docker (multi-stage standalone) / Vercel
- **Testing**: Node.js built-in test runner (`node --test`), ESLint, TypeScript (`tsc --noEmit`)

---

## Local Development

**Prerequisites**: Node.js `>= 20` (tested on `v24.21.0`) and `pnpm@12.5.1` (`corepack enable`).

```bash
pnpm install --frozen-lockfile
cp .env.example .env.local
# Fill in GROQ_API_KEY and GEMINI_API_KEY in .env.local
pnpm dev
```

Open [http://localhost:3000](http://localhost:3000). Local development uses in-memory rate limiting when `UPSTASH_REDIS_REST_*` variables are unset.

---

## Docker

Build and start the production container (injecting runtime env vars from `.env.local` or the host environment):

```bash
docker compose up --build -d
```

- Application URL: `http://localhost:3000` (override host port with `PORT=8080 docker compose up -d`)
- Health check: `GET http://127.0.0.1:3000/` (runs every 30s inside the container)
- View logs: `docker compose logs -f portfolio`
- Graceful shutdown: `docker compose down`

> **Note**: The production Docker image uses `EMBEDDING_PROVIDER=gemini` (hosted 768d embeddings) and does not bundle local ONNX/Transformers models. Do not copy `.env.local` into the image; secrets are injected at runtime only.

---

## Environment Variables

| Variable | Purpose | Required | Example |
| :--- | :--- | :--- | :--- |
| `GROQ_API_KEY` | Primary hosted LLM generation | Recommended | `gsk_...` |
| `GEMINI_API_KEY` | Failover LLM + hosted query embeddings | Required for hosted embeddings | `AIza...` |
| `EMBEDDING_PROVIDER` | Selects `gemini` (prod) or `local` (dev) | Required (`gemini` in prod) | `gemini` |
| `UPSTASH_REDIS_REST_URL` | Upstash Redis REST endpoint for distributed rate limits | Required in prod* | `https://...upstash.io` |
| `UPSTASH_REDIS_REST_TOKEN` | Upstash Redis REST bearer token | Required in prod* | `AX...` |
| `ASSISTANT_ENABLED` | Emergency kill switch (`false` returns HTTP 503) | Optional (default `true`) | `true` |
| `ALLOW_IN_MEMORY_RATE_LIMIT` | Allows single-instance in-memory limiter in `NODE_ENV=production` | Optional (default `false`) | `false` |

*\*In `NODE_ENV=production`, if `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` are missing (and `ALLOW_IN_MEMORY_RATE_LIMIT` is not `true`), `/api/assistant/chat` fails closed.*

---

## Knowledge and Embedding Indexes

Whenever you update `src/data/portfolio.ts`, `src/content/projects/*.mdx`, or `assistant/knowledge/*.md`, regenerate the index and both embedding artifacts before committing or deploying:

```bash
pnpm assistant:index
pnpm assistant:embed
EMBEDDING_PROVIDER=gemini node assistant/embeddings/build-embeddings.ts
```

Run `pnpm assistant:test` afterward to verify chunk hashes, dimensions (`384d` local, `768d` Gemini), and vector integrity.

---

## Testing

```bash
pnpm assistant:test   # Run assistant unit, integration, and regression tests (70 tests)
npx tsc --noEmit      # TypeScript typecheck
pnpm lint             # ESLint
pnpm build            # Production Next.js build
```

---

## Deployment

### 1. Vercel
- Connect the repository to Vercel (Vercel uses its native Next.js builder, **not** the `Dockerfile`).
- Configure server-only env vars (`GROQ_API_KEY`, `GEMINI_API_KEY`, `EMBEDDING_PROVIDER=gemini`, `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`).
- Redeploy if you toggle `ASSISTANT_ENABLED` in the dashboard so serverless functions pick up the updated environment variable.

### 2. Docker Self-Hosting
- Build and run with `docker compose up --build -d` (or `docker build` + `docker run -p 3000:3000 --env-file .env.local`).
- Place behind your host reverse proxy / TLS terminator if exposing publicly.
- To disable the assistant immediately without rebuilding, set `ASSISTANT_ENABLED=false` and recreate/restart the container (`docker compose up -d`).

---

## Privacy and Limitations

- **Public scope**: The assistant only answers from curated public portfolio data (`src/data/portfolio.ts`, project MDX, and `assistant/knowledge/`).
- **Third-party processing**: Visitor messages sent to the assistant are processed by hosted AI providers (Groq / Google Gemini). Do not submit sensitive or private information.
- **Accuracy & quotas**: AI-generated responses may still contain omissions or phrasing errors; citations link directly to source repositories and PRs for verification. Requests are subject to per-client and global hourly rate limits.
