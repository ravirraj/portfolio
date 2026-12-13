---
id: portfolio-engineering-decisions
title: "Portfolio Architecture & Engineering Decisions"
category: "portfolio"
sourceUrl: "https://github.com/ravirraj/portfolio"
projectOrRepo: "portfolio"
technologies:
  - "Next.js"
  - "React"
  - "TypeScript"
  - "Tailwind CSS"
  - "chess.js"
verificationStatus: "verified"
lastUpdated: "2026-12-13"
---

## Portfolio Architecture

The portfolio (`https://github.com/ravirraj/portfolio`) is built on Next.js 16 (App Router with Turbopack) and TypeScript, using a centered 760px editorial column, Geist Sans and Geist Mono typography, and CSS-variable light/dark themes. Project case studies are authored as MDX files in `src/content/projects/` and parsed with `gray-matter`.

## Interactive Daily Chess Puzzle

The Chess section integrates `https://lichess.org/api/puzzle/daily` without third-party iframes. It reconstructs positions from PGN and `initialPly` using `chess.js`, caches daily responses in `localStorage` by UTC date, falls back to a bundled collection of verified Lichess puzzles (`lagr7`, `00sHx`, `00sJb`, `00sO1`) if offline, and uses monochrome `--board-light`/`--board-dark` tokens with Cburnett SVG pieces.

## Interactive Thorfinn PFP Mascot

The hero profile picture uses two preloaded 3×3 transparent PNG sprite sheets (`thorfinn-directions.png` and `thorfinn-reactions.png`) driven by a finite-state machine (`MascotEngine`) inside `requestAnimationFrame`. Pointer tracking updates CSS `background-position` directly via DOM refs to avoid React rerenders, pauses when the tab is hidden, and respects `prefers-reduced-motion`.

## AI Portfolio Assistant & Security

The portfolio includes a hybrid RAG assistant (`assistant/`) consumed by both the web chatbot and a separate Go SSH portfolio client via `POST /api/assistant/chat`. It combines BM25 lexical search with 384-dimensional local (`all-MiniLM-L6-v2`) or 768-dimensional hosted (`gemini-embedding-001`) embeddings using Reciprocal Rank Fusion, routes generation across Groq, Gemini, and a deterministic local fallback, validates citations against retrieved chunks, and enforces HMAC client hashing, SSH Bearer/HMAC authentication, and Upstash Redis rate/budget limits.
