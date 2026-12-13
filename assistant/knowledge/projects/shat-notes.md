---
id: project-shat-readme
title: "Terminal Chat (Shat) — GitHub README & Protocol Details"
category: "project"
sourceUrl: "https://github.com/ravirraj/shat"
projectOrRepo: "Terminal Chat"
technologies:
  - "Go"
  - "TCP"
  - "SQLite"
  - "RSA-2048"
  - "AES-256-GCM"
  - "Bubble Tea"
  - "bcrypt"
  - "Docker"
verificationStatus: "verified"
lastUpdated: "2026-12-13"
---

## Protocol & Security Architecture

Shat (`https://github.com/ravirraj/shat`, featured as **Terminal Chat** on the portfolio) is a Go TCP chat application (`internal/server`, `internal/hub`, `internal/client`) with end-to-end encryption (`internal/crypto`) using RSA-2048 key pairs and AES-256-GCM (`/keyex`, `/rotate`) so the server never sees plaintext. Messages use a 4-byte length-prefixed binary framing protocol (`FrameConn` in `internal/protocol`) carrying JSON envelopes so concurrent goroutines parse message boundaries deterministically over raw TCP streams.

## Features, Auth & Testing

Each TCP client runs dedicated read/write goroutine loops managed by `internal/hub` for rooms, direct messages (`/dm`), presence, and `/typing` indicators, with per-client token-bucket rate limiting (`internal/ratelimit`). User accounts use bcrypt password hashing (`internal/auth`) and session tokens. SQLite (`internal/db`) persists users, group rooms, and offline message queues so disconnected recipients receive queued messages on reconnect. The client offers both an IRC-style Bubble Tea TUI (`./bin/client localhost:8000`) and a `--cli` mode.

The repository includes 30+ unit tests run with Go's `-race` detector (`make test-race`), benchmarks (`make bench`), `golangci-lint`, a Makefile, multi-stage Dockerfile (`docker-compose up`), and GitHub Actions CI.

## Trade-offs & Limitations Using SQLite and a custom length-prefixed TCP protocol keeps Terminal Chat self-contained without external database infrastructure, trading off multi-node horizontal clustering for single-binary simplicity.
