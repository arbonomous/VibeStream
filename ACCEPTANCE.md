# VibeStream: original specification and verification

The original December 8 specification covers a live watch platform, local capture and redaction, a coding telemetry sidecar, and a reproducible local development stack. Use synthetic data for every checklist entry below. This is a private engineering checkpoint, not a distribution build or an assurance that OCR catches all secrets.

| Scope | Implemented and exercised in isolation | Still open |
|---|---|---|
| Next.js directory and theater | Production UI; real two-viewer LiveKit video, privacy card, chat, votes, prompt/diff/status, Chapter UI; directory reads registered open profiles and recent capture state only | No hosted deployment, load test, signup or account-level voting identity. Directory profiles are operator-managed. |
| Postgres and Redis | Postgres access, retained scrubbed chat, profiles, stream lifecycle and reviewed replay chapters. Real Redis rate-limit/queue persistence and expiring state in one hub. | Multi-hub distribution and public operations were not exercised; no deployment. |
| Capture and privacy | Real X11 selected-window capture and Tesseract masking. Shared gate withdrew the selected image on unfocus, unsafe or stale focus signal and restored it afterward. Missing OCR refused frames. | Verify installed macOS capture, actual Cursor/Apple Vision, permission failure, focus races, own preview and UI. Windows capture was not tested. OCR is not a guarantee or a general proprietary-code classifier. |
| Panic, clipboard and audio | Native global-shortcut source; a local 30-second recording tail tested for discard, not a delay of viewer playback. Separately opt-in editor paste policy verified in mocked editor; live audio transport verified with generated PCM; reviewed WAV verified with real LiveKit browsers. | Mac global press from other apps, actual editor paste binding and end-to-end timing, system-wide paste coverage, actual audio device selection and permission. Experimental microphone is disabled in normal use and should stay disabled until verified. |
| Telemetry and sanitization | Workspace-scoped opt-in tracked diffs, explicit CLI prompts/build/status, local regex/entropy/path filtering plus JS/TS syntax-tree checks for recognized credential values in diffs and ZIPs. Malformed supported source is withheld. Host-only acceptance verified at the socket. | Named editor AI-agent hooks or direct log access are not implemented. Keep any future integration explicit and opt-in. macOS host copy action is unverified. Non-JS/TS files use text rules, not a syntax tree. |
| Snapshot and VOD | Explicit ZIP export, post-scan video-only local recorder, auto-chapter offsets, reviewed video fingerprint bound to Postgres chapter metadata, and actual authorized ZIP download and seek verified in browser. | No silent archive upload, raw screen recording, or automatic release. Review/staging is deliberate. Native FFmpeg discovery and recording lifecycle need on-device checks. |
| Local setup and installer | Cold restore and full production builds from a full-history Git bundle; local Docker Compose setup, isolated acceptance runner, DMG scripts and Vision helper source. | Build/install and validate the DMG on an authorized Mac. Distribution/signing/notarization and external deployment are separate, gated work. |

## Next private work

- Strengthen isolated privacy cases under malformed or stalled IPC, mixed content, and changes during capture; maintain cold restore and synthetic media runs.
- Implement an integration for a named AI coding tool only where an explicit local SDK/hook and narrow user-selected event scope are available. Never read editor histories or actual workspaces to test it.
- A real Windows capture verification, a public signup model, distributed realtime and any production launch are separate from the existing local acceptance baseline.

## Mac-only verification

Follow `HANDOFF.md` on an authorized disposable Mac or approved private runner. Use an empty synthetic Cursor project, public fake markers, separate unselected windows, and a synthetic audio input. Check the packaged app before capture, test real OS permission grants/denials, visibly verify global panic and privacy transitions in a second viewer, and leave the device controls at their original settings. Do not substitute Linux evidence for these tests.
