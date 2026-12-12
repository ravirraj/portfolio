# Portfolio Assistant — Phase 1 Knowledge Foundation

This directory contains the deterministic knowledge ingestion pipeline and evaluation fixtures for a future hybrid-RAG portfolio assistant (BM25 + dense retrieval + RRF in later phases).

## Structure

- `knowledge/`: Curated public Markdown documents supplementing `src/data/portfolio.ts` and `src/content/projects/*.mdx`.
- `ingestion/`:
  - `schema.ts`: Strongly typed `SourceDocument`, `KnowledgeChunk`, and `IndexManifest` definitions with runtime validators and extensible retrieval hooks.
  - `sources.ts`: Explicit allowlist-only source discovery (reads `src/data/portfolio.ts` directly as the single source of truth, plus allowlisted MDX and Markdown files).
  - `normalize.ts`: Deterministic Markdown and search-text normalization preserving technical identifiers (`C`, `C++`, `C#`, versions, PR `#` numbers, code symbols).
  - `chunk.ts`: Semantic heading-bounded chunking (~150–350 tokens target) keeping individual PRs, short factual records, and code blocks intact.
  - `build-index.ts`: Deterministic index generator writing `index/chunks.json` and `index/manifest.json`.
- `index/`: Generated `chunks.json` and `manifest.json`.
- `evaluation/`:
  - `fixtures/eval-questions.json`: 40-question evaluation dataset across 10 question categories.
  - `ingestion.test.ts`: Automated `node:test` suite for schema, allowlist, determinism, and edge cases.

## Commands

```bash
pnpm assistant:index   # Build chunks.json and manifest.json
pnpm assistant:embed   # Build local 384d embeddings
EMBEDDING_PROVIDER=gemini node assistant/embeddings/build-embeddings.ts  # Build hosted 768d embeddings
pnpm assistant:test    # Run all assistant unit, integration, and regression tests
```

## Production Deployment & Operations (Phase 7)

### Required Environment Variables (Server-only, never `NEXT_PUBLIC_`)
- `GROQ_API_KEY`: Primary generation provider (Groq).
- `GEMINI_API_KEY`: Failover generation provider **and** hosted query embeddings (`gemini-embedding-001`, 768d).
- `EMBEDDING_PROVIDER=gemini`: Required on Vercel/serverless so the API route uses pure-`fetch` hosted embeddings instead of local ONNX/Transformers.

### Optional Production Safety Variables
- `UPSTASH_REDIS_REST_URL` & `UPSTASH_REDIS_REST_TOKEN`: Enables cross-instance distributed rate limiting (concurrency, burst, per-minute, and global hourly budget) via atomic Upstash Redis `/multi-exec` transactions with zero extra npm dependencies. **In production (`NODE_ENV=production`), if Redis is configured and unreachable, the limiter fails closed (returns `429`) instead of allowing unrestricted per-instance hosted inference.** If Redis env vars are unset, the route uses the instance-local `InMemoryRateLimiter`.
- `ASSISTANT_ENABLED`: Emergency kill switch. Defaults to enabled. Set to `false` (or `0`, `off`, `disabled`) to immediately disable `/api/assistant/chat` (returns HTTP `503` with `code: "ASSISTANT_DISABLED"` and `Retry-After: 300`) before any rate-limit check, retrieval, or upstream provider call. **Note:** `process.env.ASSISTANT_ENABLED` is evaluated per request at runtime, but on Vercel/serverless platforms you must trigger a **redeploy** (no code change needed) for updated dashboard env vars to take effect on active functions; on a self-hosted `next start` server, restart the process.

### Pre-Deploy Verification
1. Rebuild both index and **hosted** embeddings whenever knowledge files change:
   - `pnpm assistant:index`
   - `pnpm assistant:embed`
   - `EMBEDDING_PROVIDER=gemini node assistant/embeddings/build-embeddings.ts`
2. Run `pnpm assistant:test`, `npx tsc --noEmit`, `pnpm lint`, and `pnpm build`.
3. Confirm `.env.local` is gitignored and no `NEXT_PUBLIC_*` secret keys exist.

### Rollback Procedure
- **Instant mitigation (no rebuild):** Set `ASSISTANT_ENABLED=false` in hosting environment variables to return `503` cleanly while keeping the rest of the portfolio online.
- **Full rollback:** Revert to the previous deployment in your hosting dashboard (e.g., Vercel Deployments → Promote Previous). No database migrations are used; index and embedding files are versioned in git.
