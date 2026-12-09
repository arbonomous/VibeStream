# VibeStream

Live streaming for AI-native developers ("vibe coders"). Ultra-low-latency WebRTC broadcasting paired with a **client-side zero-leak capture engine** that scrubs API keys, `.env` files and unauthorized windows **on the broadcaster's machine, before a single frame is encoded**, plus real-time AI telemetry (live prompt feed, scrubbed git diffs, viewer co-prompting).

## Monorepo layout

```
apps/
  web/                Next.js 15 (App Router) watch platform + directory + token API
  realtime/           WebSocket hub: chat, co-prompt voting, scrubbed telemetry ingest
  desktop-companion/  Tauri v2 + Rust broadcaster: capture, redaction, panic hotkey
packages/
  redaction-core/     Shared secret detection engine (TS; mirrored in Rust)
docker-compose.yml    Postgres + Redis + LiveKit (all free, self-hosted)
```

## Quick start (local, free)

Prereqs: Node 20+, Docker, and (for the native app) Rust + Tauri prerequisites.
On a Mac, `bash scripts/mac-check.sh` verifies everything and prints the one free install command for whatever is missing.

```bash
cp .env.example .env          # dev defaults work as-is
docker compose up -d          # postgres :5432, redis :6379, livekit :7880
npm install
npm run dev:realtime          # ws hub on :8787
npm run dev:web               # http://localhost:3000
```

Open http://localhost:3000, pick a stream, and you get the theater watch room. With no broadcaster live it shows demo data (labeled "demo"/"simulated feed" in the UI).

### Broadcast (desktop companion)

```bash
npm run dev:desktop             # control UI only (vite :1420)
cd apps/desktop-companion && npm run tauri dev   # full native app (needs Rust)
```

The control UI runs the **real** redaction-core engine in the preview monitor: hit "Inject fake API keys (test)" to watch secrets get masked before anything is transmitted. Native capture (ScreenCaptureKit on macOS, Graphics.Capture on Windows), the global panic hotkey and the 30s ring buffer live in `src-tauri` and are marked `TODO(native)`.

## The zero-leak pipeline (all local, per frame)

1. **Window allowlisting** - only approved windows are captured; everything else is replaced with the "Private Window / Streamer Away" card at the OS capture layer.
2. **Workspace guard** - opening `.env*`, `*.pem`, `*.key`, `credentials*`, `.ssh/*` etc. triggers a full-frame privacy blur until focus leaves (`isRestrictedPath`).
3. **Frame secret masking** - OCR word boxes are scanned with 11 named rules (OpenAI, Anthropic, GitHub, AWS, JWT, Stripe, Slack, Google, PEM blocks, email, IPv4), dotenv assignment masking, and a Shannon-entropy fallback; matches are burned in as opaque boxes pre-encode.
4. **Clipboard guard** - pasting text that matches a secret pauses outgoing frames for 3s.
5. **Panic hotkey** - `Cmd/Ctrl+Shift+X`: freeze video, mute audio, purge the trailing 30s ring buffer.
6. **Defense in depth** - chat, co-prompts and telemetry are re-scrubbed server-side by `apps/realtime` before rebroadcast.

`packages/redaction-core` ships with 40 unit tests (`npm test -w packages/redaction-core`); the Rust mirror has its own `cargo test` suite in `src-tauri/src/redact.rs`.

## What is real vs simulated (honest list)

| Piece | Status |
| --- | --- |
| redaction-core engine + tests | working, verified |
| Web directory / watch room / chat / co-prompt queue | working; demo data until Postgres + a live broadcaster exist (labeled in UI) |
| LiveKit player + token API | working; needs `docker compose up` for media |
| Realtime hub + broadcaster ingest | working (scrubs + rebroadcasts) |
| Desktop control UI + preview monitor | working against the real engine |
| Native capture / global hotkey / ring buffer | scaffolded, `TODO(native)`, not compiled here |
| VOD chapters | schema + UI working; recording pipeline writes them at runtime |
| Redis usage | provisioned in compose; in-memory fallback today |

## Security notes

- No secrets in this repo. `.env*` is gitignored; use `.env.example`.
- GitHub push protection is a feature: this repo's own test suite assembles fake secrets at runtime so no realistic key ever sits in source.
- The LiveKit dev keys in `livekit.yaml` are for localhost only. Generate real keys before exposing the server.
