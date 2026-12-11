---
id: project-shat-readme
title: "Shat (Terminal Chat) — GitHub README & Protocol Details"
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
lastUpdated: "2026-12-11"
---

## Protocol & Security Architecture

Shat (`https://github.com/ravirraj/shat`, featured as Terminal Chat on the portfolio) is a Go TCP chat application with end-to-end encryption using RSA-2048 key pairs and AES-256-GCM so the server never sees plaintext. Messages use a 4-byte length-prefixed binary framing protocol carrying JSON envelopes.

## Features, Auth & Testing

User accounts use bcrypt password hashing and session tokens. SQLite stores users, rooms, and offline message queues. The server supports presence/typing indicators and token-bucket rate limiting per client, while the client offers both an IRC-style Bubble Tea TUI (`./bin/client localhost:8000`) and a `--cli` mode. The repository includes 30+ unit tests run with Go's race detector, a Makefile, multi-stage Dockerfile, and GitHub Actions CI.
