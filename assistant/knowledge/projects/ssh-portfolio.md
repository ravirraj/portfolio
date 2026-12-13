---
id: project-ssh-portfolio
title: "SSH Terminal Portfolio (ssh-portfolio) — Architecture & Hardening"
category: "project"
sourceUrl: "https://github.com/ravirraj/ssh-portfolio"
projectOrRepo: "SSH Portfolio"
technologies:
  - "Go"
  - "Wish"
  - "Bubble Tea"
  - "Lip Gloss"
  - "SSH"
  - "Docker"
  - "SSE"
verificationStatus: "verified"
lastUpdated: "2026-12-13"
---

## Architecture & TUI Experience

The SSH Terminal Portfolio (`ssh-portfolio`, `https://github.com/ravirraj/ssh-portfolio`, live at `ssh -p 29675 ssh.ravirraj.dev`) is a hardened, read-only Go 1.27+ terminal portfolio built with Charm's **Wish v2**, **Bubble Tea v2**, and **Lip Gloss v2**. Each SSH session receives an isolated Bubble Tea model (`internal/tui`) with seven portfolio sections, Neovim-inspired `/` live search (`SearchIndex` across sections, projects, and open-source PRs), a `:` command palette (`CommandRegistry` with autocomplete that keeps hidden commands like `:space` out of suggestions), and keyboard-driven resize handling (`tea.WindowSizeMsg`).

## Security, Session Isolation & Admission Limits

The Wish server (`internal/server/ssh.go`) enforces a strict read-only TUI boundary:
- **Blocked capabilities**: Command execution (`exec`), SCP/SFTP, subsystems, local/reverse port forwarding, and non-PTY sessions are all rejected.
- **Admission & lifecycle bounds**: `SSH_MAX_CONNECTIONS` (default 10) limits concurrent TCP connections, `SSH_MAX_SESSIONS` (default 10) caps open `"session"` channels at channel-open time, `SSH_HANDSHAKE_TIMEOUT` defaults to 10s, `SSH_IDLE_TIMEOUT` to 5m, and `SSH_MAX_SESSION_DURATION` to 30m.
- **Sanitization & host identity**: Only an allowlisted set of environment variables (`COLORTERM`, `NO_COLOR`, `CLICOLOR`, `CLICOLOR_FORCE`, `LANG`, `LC_ALL`) is forwarded, PTY dimensions are clamped to `400x120`, and persistent Ed25519 host keys (`SSH_HOST_KEY_PEM` / `SSH_HOST_KEY_PATH`) prevent `known_hosts` warnings across deploys (`SSH_DEV_EPHEMERAL_HOST_KEY=true` is dev-only).

## Authenticated SSE Assistant Integration

Rather than embedding a local database, Redis client, or LLM SDK inside the SSH binary, `internal/assistant` acts as a lightweight authenticated HTTPS SSE client to the shared Next.js `POST /api/assistant/chat` RAG backend:
- Enforces HTTPS in production (HTTP localhost permitted only with `SSH_ASSISTANT_ALLOW_LOCALHOST=true`), blocks HTTP redirects (`http.ErrUseLastResponse`), disables automatic retries, and strips terminal escape sequences from streamed output.
- Authenticates with a Bearer secret (`SSH_ASSISTANT_API_KEY`) and passes per-session `X-SSH-Session-ID` identity.
- Enforces local admission guards (`serviceMaxConcurrent=2`, `serviceMaxRPM=10`, `sessionMaxConcurrent=1`, `sessionMaxRPM=3`, `sessionMaxBurst=2`) in addition to the Next.js backend's Redis budgets.

## Hidden Asteroid Field Arcade & Braille Optimization

The `:space` command launches a deterministic 15 FPS Asteroid Field simulation (`internal/arcade`, seeded with `rand.NewPCG`) rendered via a `2x4` dot-matrix **Unicode Braille** `Canvas` (with ASCII fallback). Profiling-driven optimization preallocates `dots` and `layers` backing slices to avoid per-frame slice allocations (`BenchmarkEngineStepAndRender` on Linux: `56,695 ns/op`, `21,375 B/op`, `207 allocs/op`). Server-wide concurrency is capped at 3 active games via `arcade.Limiter`, and `SessionGuard` guarantees idempotent slot release on either TUI exit or SSH context cancellation.

## Non-Root Docker Deployment & Measured Benchmarks

The multi-stage `Dockerfile` compiles a static `CGO_ENABLED=0` binary with `-trimpath -ldflags="-s -w"` on `golang:1.27.5-alpine` and runs as `nonroot:nonroot` on `gcr.io/distroless/static-debian12:nonroot` (read-only rootfs, no shell, CA certificates included). Standard hosting profile targets `512 MiB` / `1 vCPU` (`GOMEMLIMIT=400MiB`); constrained profile targets `256 MiB` (`SSH_MAX_CONNECTIONS=6`, `SSH_MAX_SESSIONS=6`, `GOMEMLIMIT=200MiB`).

**Measured local Linux container performance** (`1 vCPU`, `512 MiB`, `tui-portfolio:phase7` — local Docker benchmark, not production hosting telemetry):
- Idle (0 visitors): `0.00%` CPU, `10.72 MiB` memory (`3.49 MiB` on `256 MiB` limit).
- 10 simultaneous visitors: `20.98 MiB` memory.
- 3 simultaneous active arcade games (15 FPS): `9.10%` CPU, `15.11 MiB` memory, `~28.8 KB/s` combined SSH output.
- 100 connect/disconnect cycles: `3.241s`, `11.30 MiB` post-test memory, zero leaked goroutines (`5 -> 5`).

## Trade-offs & Known Limitations

- **Thin client trade-off**: Delegating AI RAG to the Next.js API keeps the SSH container stateless and ~10 MiB idle, at the cost of requiring HTTPS connectivity and a valid `SSH_ASSISTANT_API_KEY` for Ask AI.
- **Testing limitation**: `go test -race` requires CGO and `gcc` (run in Linux containers rather than Windows without `gcc`), and live assistant integration must be verified against a running Next.js backend.
