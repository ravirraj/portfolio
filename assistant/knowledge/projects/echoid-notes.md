---
id: project-echoid-readme
title: "EchoID — GitHub README & CLI Details"
category: "project"
sourceUrl: "https://github.com/ravirraj/echoId"
projectOrRepo: "EchoID"
technologies:
  - "Go"
  - "FFmpeg"
  - "STFT"
  - "yt-dlp"
  - "PulseAudio"
verificationStatus: "verified"
lastUpdated: "2026-12-11"
---

## Fingerprinting Pipeline

EchoID (`https://github.com/ravirraj/echoId`) is a Go 1.26+ command-line audio fingerprinting engine. It converts audio to mono samples, builds a spectrogram via STFT with a Hann window, detects local maxima in time-frequency space, pairs nearby peaks into `(freq1, freq2, Δt, anchorTime)` hashes, and matches queries by voting on consistent time offsets.

## CLI Commands & Configuration

Supported subcommands include `echoid add` (with optional `-artist` and `-album` flags), `echoid match` for audio clip queries, `echoid listen` for live microphone capture (via PulseAudio on Linux, defaulting to 10 seconds), and `echoid youtube` (via `yt-dlp`) to download and index tracks.

Configuration uses `ECHOID_DB_PATH` (default `fingerprints.db`) and `ECHOID_TEMP_DIR` (default `temp`). The test suite runs 27 tests under Go's `-race` detector alongside benchmarks (`make test`, `make bench`, `make vet`).

## Benchmark Scope Note

The reported **0.12 ms per query** benchmark (from a 50-song, 10,000-fingerprint test index) measures **in-memory fingerprint matching/lookup latency only**—it does not represent full FFmpeg audio decoding, STFT spectrogram generation, microphone capture, or end-to-end song identification latency.
