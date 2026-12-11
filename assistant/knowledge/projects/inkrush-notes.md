---
id: project-inkrush-readme
title: "InkRush — GitHub README & Multiplayer Architecture"
category: "project"
sourceUrl: "https://github.com/ravirraj/inkRush"
projectOrRepo: "InkRush"
technologies:
  - "Go"
  - "Gin"
  - "React"
  - "Vite"
  - "WebSockets"
  - "HTML5 Canvas"
verificationStatus: "verified"
lastUpdated: "2026-12-11"
---

## Multiplayer & Canvas Sync

InkRush (`https://github.com/ravirraj/inkRush`) is a real-time multiplayer drawing and guessing game inspired by Skribbl.io, built with a Go + Gin WebSocket backend and a React + Vite frontend using the HTML5 Canvas API. Stroke coordinates are normalized against canvas bounds so drawings render consistently across different screen sizes.

## Game Loop & Resilience

The server drives room lifecycles, word selection, turn timers, and live scoreboards. High-entropy session IDs replace predictable identifiers, graceful disconnect handling triggers instant turn transitions when the active drawer leaves, and a per-client rate limiter drops WebSocket message floods.
