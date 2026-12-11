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
lastUpdated: "2026-12-02"
---

## Overview

Anatomy turns any public TypeScript or JavaScript repository into an interactive dependency map. Users paste a repository URL (such as `github.com/sindresorhus/p-limit`) and Anatomy parses the source, folds files into folders, draws imports as edges, and answers structural questions without guessing connections between files.

## Problem Solved

Codebases often accumulate structure that nobody on the team has read—files importing through three layers of re-exports, utilities that forty files depend on, or unreferenced modules. Anatomy surfaces real import graphs directly from source rather than relying on heuristic guesses.

## Setup & Deployment Modes

Anatomy supports two local development setups: running the app alongside local Supabase services via Docker Compose (`pnpm dev:docker`), or running Node.js locally with hosted Supabase in the cloud (`pnpm dev`), authenticated with Clerk and configured with Gemini keys.
