---
id: project-anatomy
title: "Anatomy — Repository Dependency Mapper"
category: "project"
sourceUrl: "https://github.com/ravirraj/anatomy"
projectOrRepo: "Anatomy"
technologies:
  - "TypeScript"
  - "JavaScript"
  - "Next.js"
  - "Supabase"
  - "Clerk"
  - "Gemini"
  - "Docker"
verificationStatus: "verified"
lastUpdated: "2026-12-13"
---

## Overview

Anatomy (`https://github.com/ravirraj/anatomy`) turns any public TypeScript or JavaScript repository into an interactive dependency map. Users paste a repository URL (such as `github.com/sindresorhus/p-limit`) and Anatomy parses the source with `ts-morph`, folds files into folders, draws imports, re-exports, dynamic `import()`, and `require()` calls as edges, and answers structural questions without ever guessing connections between files.

## Problem Solved

Codebases often accumulate structure that nobody on the team has read—files importing through three layers of re-exports, utilities that forty files depend on, or unreferenced modules. Anatomy surfaces real import graphs directly from `ts-morph` AST parsing; AI is restricted to explaining and labeling nodes rather than inferring edges or walking the graph where deterministic arithmetic applies.

## Setup & Deployment Modes

Anatomy is built with Next.js, TypeScript, `ts-morph`, Clerk authentication (organization-scoped analyses), Supabase persistence, and Gemini for structural labeling/Q&A. It supports two local development setups: running the app alongside local Supabase services via Docker Compose (`pnpm dev:docker`), or running Node.js locally with hosted Supabase in the cloud (`pnpm dev`).

## Scope & Known Limitations

- **Language & Repository Scope**: Anatomy targets public TypeScript and JavaScript repositories; non-JS/TS languages and private repositories requiring custom credentials are outside its documented scope.
- **Honest Coverage**: Every skipped file is reported with a reason and count rather than silently dropped, and edges are strictly derived from static `ts-morph` AST parsing rather than runtime execution. Hosted-only setup is noted in the README as unverified compared to the Docker Compose workflow.
