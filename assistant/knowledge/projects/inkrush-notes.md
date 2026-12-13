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
lastUpdated: "2026-12-13"
---

## Multiplayer & Canvas Sync

InkRush (`https://github.com/ravirraj/inkRush`) is a real-time multiplayer drawing and guessing game inspired by Skribbl.io, built with a Go + Gin WebSocket backend and a React + Vite frontend using the HTML5 Canvas API. Stroke coordinates are normalized against canvas bounds so drawings render consistently across different screen sizes.

## Game Loop & Resilience

The Go server drives room lifecycles, word selection, turn timers, and live scoreboards, guarding shared room state with mutexes. High-entropy session IDs replace predictable identifiers and restore game progress, scores, and active canvas strokes on reconnect. Graceful disconnect handling triggers instant turn transitions when the active drawer leaves, and a per-client rate limiter drops WebSocket message floods.

## Trade-offs & Limitations

- **In-Memory Room State**: Keeping room state in Go memory with mutex synchronization enables low-latency WebSocket broadcasts without external database round-trips, at the trade-off of single-instance state rather than multi-node clustering.
