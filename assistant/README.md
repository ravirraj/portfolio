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
pnpm assistant:test    # Run ingestion unit tests
```
