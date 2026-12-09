# VibeStream — Handoff Notes

Written for whoever picks this up next (Google Antigravity). Current state as of
commit `fe337c7` on `main`.

## What VibeStream is

A privacy-first screen-sharing tool: a macOS companion app captures only
allowlisted windows, runs OCR secret-detection on every frame, burns opaque
boxes over anything that looks like a credential, and publishes only the
redacted frames to a LiveKit room. A Next.js web app serves the watch room.

Monorepo layout:

- `packages/redaction-core` — TS secret-pattern rules + entropy detection (40 unit tests, all passing)
- `apps/web` — Next.js app: landing, watch room at `/watch/<slug>`, `/api/token` LiveKit token endpoint
- `apps/realtime` — signaling + E2E script (`scripts/e2e.mjs`, 7/7 checks passing)
- `apps/desktop-companion` — Tauri app (React frontend + Rust backend): window enumeration, capture, OCR redaction, publish
- Root `docker-compose.yml` — Postgres, Redis, LiveKit (self-hosted, free only)

## Working vs untested

Verified working on the owner's Mac (macOS, Apple Silicon, OrbStack docker):

- Window enumeration via `xcap` feeding the Allowlist UI (real windows, real app names)
- Live 1fps frame capture of the selected window, preview in the app
- OCR redaction via `tesseract` CLI (TSV mode): detected secrets get opaque boxes burned into the frame before anything else sees it
- Panic hotkey registered (freeze + hide)
- Docker compose stack (postgres/redis/livekit), web app, E2E script

Verified working in a sandbox end-to-end test (real LiveKit server binary, real
Next.js app, real Node publish helper, synthetic frames): token issuance via
`/api/token`, helper connects and publishes a SCREENSHARE video track, a viewer
subscribes and receives real frame data with correct dimensions and pixels.

NOT yet tested on the owner's Mac (next thing to verify):

- Rust compile of the latest `main.rs` commands (`start_publish`, `stop_publish`, `set_publish_window`)
- The full Go Live handoff on his machine (webview publish attempt -> native fallback)
- WKWebView WebRTC behavior (expected to fail; that is why the fallback exists)
- Screen Recording permission flow on first native publish

## Go Live fallback design (important)

The primary publish path captures a canvas in the Tauri webview and publishes
it with the LiveKit JS SDK. On the owner's Mac this fails with
`TypeError: Load failed` — WKWebView's fetch/WebRTC support is the likely
cause, and `/api/token` now sends CORS headers, which may or may not fix it.

The fallback (this is the expected path on macOS today):

1. Frontend `startStop()` tries webview publish first. On throw, it calls the
   Rust `start_publish` command with the focused window id and stream slug.
2. Rust spawns `node publish-helper.mjs` (cwd = `src-tauri`, so Node module
   resolution walks up to the workspace `node_modules`) and starts a thread
   that captures + OCR-redacts a frame every ~1s and writes it to the helper's
   stdin as one JSON line: `{"png": "<base64>", "width": N, "height": N}`.
3. The helper (`apps/desktop-companion/src-tauri/publish-helper.mjs`) fetches a
   publisher token from `http://localhost:3000/api/token` itself (no CORS),
   joins the room via `@livekit/rtc-node`, and publishes the frames as a
   `SOURCE_SCREENSHARE` video track.
4. The LIVE pill shows which engine is active (`webview` or `native`). If both
   fail, the UI shows both real error texts.

Zero-leak gate (do not weaken): only frames with `redacted=true` are ever
written to the helper or drawn to the publish canvas. If OCR fails or
tesseract is missing, `redacted` is false and nothing publishes. A stale
redacted frame on screen is always preferable to a live unredacted one.

Gotcha already fixed, keep it: `rtc-ffi-bindings`' `TrackPublishOptions`
constructor silently drops enum fields. Options must be built with
`TrackPublishOptions.fromJson({ source: 'SOURCE_SCREENSHARE' })`.

Window switching while live: the frontend calls `set_publish_window`, which
retargets the Rust capture thread without reconnecting. The new window's
frames go through the same OCR gate before publish.

## Exact run steps

Prereqs on the Mac: node 22, docker (OrbStack), cargo, tesseract (`brew install tesseract`), git. All present as of this handoff.

```bash
# 1. stack
cd ~/VibeStream && docker compose up -d
# 2. web app (separate terminal)
cd ~/VibeStream/apps/web && npm run dev
# 3. companion app (separate terminal)
cd ~/VibeStream && git pull && cd apps/desktop-companion && npm install && npm run tauri dev
# 4. watch room
open http://localhost:3000/watch/frostridge-live
```

Dev defaults (LiveKit `ws://localhost:7880`, devkey/secret, signaling
`ws://localhost:8787`) are hardcoded as fallbacks so zero-config works; root
`.env` is compose-only. No secrets are committed anywhere; the publisher token
defaults to `dev-publisher-token` (local dev only).

## Leak-test protocol

Synthetic strings chosen to exercise the detector: `AKIAIOSFODNN7EXAMPLE` is
AWS's own documentation placeholder, matches the AWS-key rule, and is fake.
`MARKER ZEBRA 4242` matches no rule and is low-entropy, so it is never masked
and serves as a wrong-window detector.

Setup: TextEdit with `HELLO FROM TEXTEDIT` and `AKIAIOSFODNN7EXAMPLE` on
separate lines. Notes (any other app) with `MARKER ZEBRA 4242`, visible on
screen.

- A. Select TextEdit, Go Live. PASS: watch room shows `HELLO FROM TEXTEDIT`,
  the AKIA line under a black box. Readable key = FAIL (leak).
- B. While TextEdit is selected, `MARKER ZEBRA 4242` must never appear in the
  stream even though its window is on screen. Appearing = FAIL (wrong window).
- C. Switch the dropdown to the Notes window. PASS: within ~3s the stream
  shows `MARKER ZEBRA 4242`, all TextEdit content gone, no unredacted flash
  during the switch. (An OCR hiccup skips that frame and holds the previous
  redacted one; that is correct, not a leak.)
- D. With the stream live, stop the web app. PASS: app shows the real publish
  error, watch room gets no new frames (frozen last redacted frame or
  disconnect), never an unredacted one. Restart the web app, Go Live again.

## Known caveats

- Word-level OCR: tesseract TSV gives per-word boxes, so a secret split across
  lines (a multi-line PEM key) is NOT caught by the regex rules. The entropy
  rule (>= 4.5 bits/char, len >= 20 per token) partially covers this but not
  across line breaks. Biggest known gap.
- Frames are downscaled to 1280px wide before OCR (full-Retina OCR froze the
  app). Small fonts can become unreadable to tesseract and evade detection.
- Publish cadence is ~1fps (capture + OCR is the bottleneck). Fine for a watch
  room, not for video.
- First-run allowlist heuristic may check nothing on a fresh machine
  ("everything starts occluded"); widen `DEFAULT_ALLOW_APPS` in
  `capture.rs` as needed.
- macOS Screen Recording permission prompt appears on first capture; the app
  must be restarted after granting it.
- The web demo-mode window list is simulated; native mode does not use it.
  Everything else in the native path is real.
