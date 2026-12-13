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
lastUpdated: "2026-12-13"
---

## Fingerprinting Pipeline

EchoID (`https://github.com/ravirraj/echoId`) is a Go 1.26+ command-line audio fingerprinting engine structured across `internal/audio`, `internal/spectrogram` (STFT with Hann window), `internal/peaks` (2D local maxima), `internal/fingerprint` (peak pairing into `(freq1, freq2, Δt, anchorTime)` hashes), `internal/db` (in-memory hash index with `gob` persistence), and `internal/matcher` (offset histogram voting and threshold matching).

## CLI Commands & Configuration

Supported subcommands include `echoid add` (with optional `-artist` and `-album` flags), `echoid match` for audio clip queries, `echoid listen` for live microphone capture (via PulseAudio on Linux, defaulting to 10 seconds), and `echoid youtube` (via `yt-dlp`) to download and index tracks.

Configuration uses `ECHOID_DB_PATH` (default `fingerprints.db`) and `ECHOID_TEMP_DIR` (default `temp`). The test suite runs 27 tests under Go's `-race` detector alongside benchmarks (`make test`, `make bench`, `make vet`).

## Benchmark Scope & Limitations

- **Measured Benchmarks (12th Gen i5-12450HX)**: `GenerateSpectrogram` (2s @ 44.1kHz): `~6.6 ms` (`348 allocs`); `DetectPeaks` (200x256): `~2.2 ms` (`1,564 allocs`); `GenerateFingerprints` (500 peaks): `~26 us` (`4 allocs`); `Match` (50 songs × 200 fps = 10,000 fingerprints): `~120 us` (**0.12 ms**, `57 allocs`); `SaveLoad` (100 songs × 100 fps): `~1.4 ms` (`10,748 allocs`). The **0.12 ms** figure measures `Match` hash-lookup only—not FFmpeg decoding, STFT, or end-to-end identification latency.
- **Known Limitations (implemented vs. planned)**: Matching quality depends on clean audio and sufficient indexed material; `listen` assumes PulseAudio on Linux; `youtube` requires `yt-dlp` with browser cookies (and optionally Deno); and fingerprint parameters are compile-time constants. SQLite storage, cross-platform mic capture, continuous listening, and a Web/gRPC API are listed as future work, not implemented.
