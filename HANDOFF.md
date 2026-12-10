# VibeStream verification checklist

## What the isolated test covers

- The Linux/X11 smoke test opens two real browser windows with synthetic content on an isolated virtual display. The shared production capture path enumerates both, returns only the selected window, and masks a fake key. The selected control stays readable, and the second window's colored marker is absent. Missing-window and OCR-unavailable checks reject the frame. The production watch room also displayed that masked capture over LiveKit. This is not a macOS or Cursor capture test.

- Two separate browser viewers connected to the local watch room. Chat and a co-prompt vote appeared on both. The native Node helper published real LiveKit video using a synthetic image. Shared prompts, diff excerpts and build milestones showed up in both browsers. Stopping the helper removed the video track.
- The realtime integration test checks authentication boundaries, room isolation, chat redaction, per-connection vote deduplication, prompt and diff scrubbing, status, chapter creation, late joins, and disconnect state.
- The Rust OCR test runs the same masking code used by capture, using Tesseract and a synthetic PNG. It checks that the fake-key region acquires an opaque mask and the control text outside that region stays unchanged. The web test supplies only an already-processed image; it does not exercise OS capture.
- The browser-only broadcaster preview cannot start publishing. It shows examples while developing the UI. The native app does not supply fake windows or fake frames.

## What still requires a trusted Mac test machine

1. Build `npm run build:mac`, install the local DMG on a clean Mac, verify its bundled Vision helper and the LiveKit client start without Node, Rust or Tesseract installed, and check the Screen Recording permission and relaunch behavior. Do not bypass native security settings. This is an unsigned local build path, not a release.
2. Open a new empty Cursor project with only synthetic files. Use `AKIAIOSFODNN7EXAMPLE` (AWS's documented fake access key) plus a harmless visible marker. In a separate, unselected window, place a different harmless marker.
3. Test both light and dark themes and default and large font sizes. Capture the viewer output from stream start, resize, minimize/restore, allowlist removal, panic and disconnect. Confirm the selected-window marker appears while the fake key is masked, the unselected marker never appears, and the track ends on panic/allowlist removal. Leave the live browser on the same room to confirm it reports no video after stopping.
4. Repeat with OCR unavailable in a controlled test build; no frames may transmit. Repeat with the realtime service off; the app must not claim it is broadcasting successfully.
5. Record each case and its screen/font/zone limitations. Do not describe any fixture pass as proof that all secrets will be recognized.

## Milestone 2: workspace and room

Private room access was tested in two browsers and at the video token endpoint. The realtime integration tested Postgres chat history after a service restart and host-only suggestion acceptance. The opt-in workspace sidecar was tested against a throwaway Git repo and event feed; ignored, unselected, linked and restricted files were not sent, an external Git filter was not executed, and departures from scope failed closed. The browser web build and server tests can be resumed without any real workspace or Mac data.

## Milestone 4: reviewed downloads and seekable replay

A registered private room can serve a host-reviewed local ZIP and an already-reviewed MP4 from a dedicated server directory. The browser verified that a wrong or missing code cannot mint download URLs, an invalid URL is denied, real ZIP download works, and clicking a chapter actually seeks the replay. These tests used only a generated ZIP and synthetic four-second video. The host still reviews and stages the files; there is no upload UI.

## Milestone 5: local post-scan recording

The live Node publisher created an opt-in local MP4 draft from its supplied, already-scanned video frames, alongside generated chapter offsets for shared prompt and successful build events. The isolated test used two real LiveKit browser viewers and verified the draft was not created before opt-in, it appeared after the explicit save command, and both chapter offsets were within the resulting media. FFmpeg must be installed locally. Use `VS_TEST_RECORDING=1` on the documented watch integration test; set `VS_TEST_MASKED_OUTPUT` to the generated masked fixture for `npm run test:recording`. Stop and save the recording before stopping the broadcast. On abrupt native termination a partial file may remain but is not staged or finalized. The Mac app recording control and its FFmpeg executable discovery have not been tested on-device.

## Milestone 6: reviewed replay registry and directory privacy

Postgres stores the approved replay fingerprint and chapter list. The browser opened a synthetic registered four-second MP4 and sought to its chapter after the local authoring manifest was removed. An unregistered or modified file was denied, including when reusing the previously issued URL. The directory lists only explicitly open, registered streams and uses their stored profile names. The integration checked that a private room's metadata was absent. See `npm run test:reviewed-replay`; use a disposable database, asset directory and a masked synthetic MP4 and ZIP.

## Milestone 7: Redis-backed live state

With Redis configured, the realtime hub stores scrubbed co-prompts, votes and acceptance separately from expiring live-state records, and uses Redis for a per-connection message rate cap. Socket restart tests verified restored suggestions, votes and host acceptance without restoring a stale broadcaster. Existing Postgres and loopback modes remain separate. This is a single-hub design; reconnect identity and cross-process voting are not implemented.

## Milestone 9: local focus and panic wiring (partial verification)

A local VS Code API extension supplies a short-lived focus safety bit for one explicitly enabled workspace. The Rust gate rejects stale, unknown or changed generations and emits a stock privacy card rather than opening private pixels. The X11 fixture confirmed accurate focus lookup across two real windows in addition to OCR masking; a bug in the upstream X11 focus accessor required a direct window-ID check. Source also wires a native global panic registration and blocks Go Live when registration fails. The TypeScript build, editor policy unit test and Rust guard fixture pass. Full Tauri compilation in this sandbox stops before app code at missing GLib/WebKit native development packages. Native shortcut registration, Cursor extension behavior, app pairing and macOS occlusion (`xcap` uses foreground app and stacking order there) are not verified. Do not treat the code as protection for visible side panels, terminals or two open editor panes.

## Milestone 10: workspace CLI and local recording tail

The tested local CLI creates a private workspace feed and accepts explicit prompt text on stdin, known status values and a successful build bookmark. It scrubs before writing, refuses linked feeds, and does not transmit or execute commands. The actual sidecar ignored the initial event and delivered only the new scrubbed fixture prompt and build marker. The recorder now delays local encoding of the latest 30 seconds of draft frames in memory. Its unit test checked age-out, explicit flush and discard. This does not rewind or purge video already delivered to a viewer, and native panic timing has not been verified.

## Milestone 11: optional reviewed audio track

The publisher can play one explicitly selected local mono PCM WAV, with no microphone or system audio capture. Two actual Chromium viewers received a LiveKit audio track from a generated sine-wave WAV; a synthetic private-card signal removed the track from both. The provider token allows only the screen and screen-audio sources for the authenticated publisher. The same test verified post-scan draft recording, live video and room actions. Native Tauri audio control and OS behavior are not covered by this test, and live microphone capture was not part of that milestone.

## Milestone 12: synthetic preview and opt-in editor paste guard

A separate local synthetic test window is built into the desktop UI, not allowlisted by default. Its Vite production output is verified; opening it through Tauri on a Mac is not. The VS Code API adapter now has a separate opt-in paste command: a masked-state signal is written immediately for recognized sensitive text or unreadable clipboard data, paste is refused, and the state remains private for at least three seconds. A mocked editor integration exercised opt-in, synthetic token rejection, no clipboard text in the signal, normal insertion and continuing hold. This is editor-shortcut protection only, not global clipboard protection, and Cursor keybinding interception still needs on-device testing.

## Milestone 13: viewer privacy state

The watch room now shows fresh, authenticated broadcaster-reported capture state and removes it after the publisher stops or state goes stale. It does not claim that OCR can guarantee protection. In the production watch room, two Chromium viewers saw the privacy state and actual stock card over LiveKit, then returned to the scanned synthetic window on resumption. The card also removed the separately enabled reviewed audio track. This validates delivery and display, not macOS OS focus, Cursor paste handling or authorization to capture real data.

## Milestone 14: Postgres stream metadata and lifecycle

An admin-only CLI assigns a display profile and title to an already registered room without changing access. Authenticated capture events update the stored stream lifecycle; disconnect drops its live state, and stale heartbeats are excluded in the directory. Disposable Postgres verified an open fixture's title/profile, offline before the first frame, live after a capture report, offline when a timestamp was stale and offline after disconnect. Private metadata stayed out of the directory. The same test exercised the reviewed replay. These are operator-managed profiles, not end-user sign-in accounts.

## Still to build against the original specification

See [ACCEPTANCE.md](./ACCEPTANCE.md) for the scope-by-scope status and what requires a trusted test host.

- On-device editor focus guard and native capture states. Reviewed replay chapters persist in Postgres and alongside local MP4s.
- On-device global panic verification, system-wide or on-device clipboard safeguards, native verification of recording purge timing, live microphone capture, a live test of the Cursor prompt hook, and verified source-side focus integration. The workspace sidecar never reads editor history.
- macOS build, install, Vision OCR and Cursor capture require an authorized test host. Deployment and signed distribution are separate gated work.

## Reproduce the isolated media test

`bash scripts/local-acceptance.sh` builds the browser and service code, generates a masked synthetic PNG and a pure audio tone, launches temporary test services, and runs the two-viewer test. It requires a local LiveKit binary, a Chromium binary and an IPv4 test interface reachable by the browser and Node RTC client. The all-loopback ICE attempt on the original isolated host did not deliver a browser media track; the host's isolated interface did. This test uses no Postgres, Redis, microphone, desktop session, real credentials or personal workspace. The Postgres and Redis checks are documented and run separately.

## Milestone 16: shared gate in a real X11 transition test

The real-window fixture now invokes the same gate as the Tauri preview and publisher. With two synthetic Chromium windows in Xvfb, it checked an explicit unsafe signal, stale signal, fresh sustained healthy signal, focus moving to the other window and back, and unavailable OCR. Unsafe, stale and unfocused results were the exact generated stock card and the refocused result contained the masked fixture. Not a Mac, Cursor, OS hotkey or actual clipboard test.

## Milestone 17: experimental microphone transport, kept disabled

The source includes an opt-in, exact-device frontend and bounded PCM publisher with a fail-closed privacy signal. The stock native app hides and blocks it unless `VS_EXPERIMENTAL_MICROPHONE=1`. With `VS_TEST_PCM_MIC=1`, the isolated acceptance script used generated PCM only. It verified no media before explicit arming and selected-window state, track delivery to two Chromium viewers, privacy cut without automatic resume, and explicit stop. Native input enumeration, the OS permission prompt, actual device enforcement, capture/selection in WebKit and native panic speed are not verified. No microphone or user devices were accessed. This is not automatic speech redaction, and the video draft does not contain microphone audio.


## Milestone 19: explicitly shared Cursor prompt and publisher IPC stop

A local, uninstalled Cursor `beforeSubmitPrompt` adapter writes only marked prompts from a selected single Git root to a private feed. It refuses attachments, ignores other envelope fields, masks recognized credentials locally, and never controls Cursor or transmits directly. The actual sidecar and two local production watch-room browsers received the scrubbed synthetic event; unmarked prompts stayed out. Actual Cursor installation and hook firing are unverified. Run `npm run test:cursor-hook` for additional malformed, attachment and cross-workspace checks.

The publisher now requires an explicit frame privacy bit and bounds PNG decoding. Both `VS_TEST_FAULT=stalled` and `VS_TEST_FAULT=malformed` were exercised independently with `bash scripts/local-acceptance.sh`. In both runs the production helper closed its sidecar and LiveKit connection and both actual Chromium viewers lost the track and returned to waiting. The tests do not certify native Tauri shutdown timing, device access or network failure behavior outside the fixture.

## Milestone 20: CI pipeline and redaction/privacy parity

Added unified test scripts (`test:editor-guard`, `test:rust`, `test:ci`) and a GitHub Actions CI workflow (`.github/workflows/ci.yml`) covering production builds, workspace unit tests, editor-guard tests, integration scripts, Rust focus-guard/OCR/recording checks, and disposable Postgres/Redis integration runs.

Aligned secret and path redaction rules across `@vibestream/redaction-core`, the Rust desktop pipeline (`redact.rs`), and the editor paste guard (`clipboard-policy.cjs`): added `uri-credentials` detection, fixed `extraRules` support and non-global pattern handling in `scrubText`, cached compiled Rust rules with `OnceLock`, brought `private-key-block` and restricted path segment/extension matching into parity (`.keystore`, `.jks`, Windows backslashes, and case-insensitive `.ssh`/`.gnupg`/`.aws` segments), added Stripe/Slack/Google/credentialed-URI/entropy checks to the editor paste guard, and extended structured fail-closed scrubbing in `scrubSource` to `.json` files (preserving top-level `package.json` dependency maps while withholding malformed JSON). Verified in this Linux environment across all Node, editor-guard, Rust OCR/focus-guard, recording, and disposable Docker Postgres/Redis checks; macOS on-device DMG, Vision OCR, global panic shortcut, and live Cursor execution remain open for an authorized Mac host.

## Milestone 21: Server/web hardening and automated E2E in CI

Separated realtime WebSocket rate limits for authenticated broadcasters (`60` msg/5s in-memory and Redis) vs. viewers (`12` msg/5s) in `apps/realtime`, with regression assertions in `apps/realtime/scripts/e2e.mjs` confirming a 15-message broadcaster status burst stays connected while a 13-message viewer burst still closes with `4429`.

Hardened `apps/web`: added baseline response security headers (`X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY`, `Permissions-Policy`) in `next.config.mjs`, validated JSON parsing/plain-object bodies to return HTTP `400` on `/api/room-assets`, and wrapped `/api/streams` in `try/catch` with `503` on DB failures and `cache-control: no-store`.

Added `scripts/reviewed-replay-ci.sh` (`npm run test:reviewed-replay:isolated`) to run the full Postgres + Next.js + realtime + headless Chromium reviewed replay/ZIP download/security-header/400 E2E suite in isolation, added opt-in `VS_TEST_DISABLE_BROWSER_SANDBOX=1` support to `scripts/room-archive-test.cjs` and `scripts/linux-capture-test/run.sh`, and wired both `test:reviewed-replay:isolated` and the real-X11 multi-window capture/focus-gate job (`linux-x11-capture`) into `.github/workflows/ci.yml`. Verified in Linux and GitHub Actions CI; macOS on-device DMG, Vision OCR, global panic shortcut, and live Cursor execution remain open for an authorized Mac host.

## Milestone 22: LiveKit media acceptance and macOS build/DMG verification in CI

Added `scripts/livekit-acceptance-ci.sh` (`npm run test:media:isolated`) to extract the pinned `livekit/livekit-server:v1.14.0` binary, bind to the isolated `docker0` interface when `VS_TEST_LIVEKIT_NODE_IP` is unset, and execute `scripts/local-acceptance.sh` (with `VS_TEST_PCM_MIC=1` and `VS_TEST_FAULT=malformed` by default, plus LiveKit HTTP readiness probing on port `7880`).

Strengthened `scripts/verify-mac-dmg.sh` to verify `@vibestream/redaction-core/source` loads from the mounted `.app` runtime, and added `livekit-media-acceptance` (`ubuntu-latest`) and `macos-broadcaster-build` (`macos-latest`) jobs to `.github/workflows/ci.yml`. The `macos-broadcaster-build` job runs `cargo test --locked` on `apps/desktop-companion/src-tauri`, compiles the Swift Apple Vision helper (`vision-ocr.swift`), builds the unsigned `.dmg`, and runs `scripts/verify-mac-dmg.sh` against synthetic `fixture.png`. Interactive Mac permissions, real window/Cursor capture, global shortcut presses, and signing/notarization still require a trusted interactive Mac test machine.

