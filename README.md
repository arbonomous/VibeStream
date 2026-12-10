# VibeStream

Watch someone build software live. The macOS broadcaster sends a selected window to a LiveKit room. Viewers can chat, suggest prompts, and vote. The broadcaster can share a prompt or diff excerpt and mark a successful build without giving the app access to editor logs or the clipboard.

**OCR helps spot sensitive text; it cannot guarantee detection.** Only share a window with content you are willing to show. Do not use real credentials in a stream or in a privacy test. Use **Open synthetic test** in the native Broadcaster to open a separate local window with only public fake markers; it is never auto-allowlisted.

## Local room

Requires Node.js 22.12+ and Docker Compose. From the repository:

```sh
npm ci
docker compose up -d livekit
npm run dev:realtime  # terminal 1
npm run dev:web       # terminal 2
```

Open `http://localhost:3000` and choose **Open watch room**. The default room is `frostridge-live`. Sample rooms are separate and do not open video or chat connections. No sign-in or paid service is required for local testing. Room history is held in memory, capped, and lost when the realtime service stops. Session chapters mark shared prompts and manual build events; they do not record or rewind video.

Only expose a secured deployment after setting private credentials, access controls, HTTPS/WSS, and browser-reachable LiveKit media ports. Loopback defaults are for one machine, not a remote stream. Knowing a room slug is not an access control. The simplest loopback flow runs without Postgres or Redis. The sections below describe how to enable and test each service.

## macOS broadcaster

To build a drag-to-Applications DMG, use macOS with Xcode Command Line Tools, Rust, and Node.js 22.12+:

```sh
npm ci
npm run build:mac
```

The build packages Node.js, the native LiveKit client, and a helper that uses Apple's on-device Vision framework. Recipients of the DMG do not need Node, Rust, a source checkout, or Homebrew OCR. The DMG is an unsigned local build; signed and notarized distribution is not set up. The room services still need to be running separately. See [HANDOFF.md](./HANDOFF.md) for checks required before claiming a working native install.

For development, install Tesseract locally, then run `npm run tauri -w apps/desktop-companion -- dev`. Grant the app Screen Recording permission if macOS prompts and relaunch. Choose and allow a window, preview it, then press **Go live**. Open the same room slug in the watch page. **Panic stop** tears down publishing. The native app attempts to register Command+Shift+X (Ctrl+Shift+X outside macOS) globally and blocks going live if registration fails. This shortcut still needs on-device verification. Clearing panic does not restart the stream. Stop the stream before changing windows.

## Checks

```sh
npm test
npm run test:realtime
npm run build
cargo test --locked --manifest-path scripts/ocr-test/Cargo.toml
```

To test the complete local video and room path with two Chromium viewers, start LiveKit, realtime, the web server, and `npm run dev:desktop` on ports 7880, 8787, 3000, and 1420. Then run:

```sh
VS_TEST_MASKED_OUTPUT=/tmp/vibestream-masked.png cargo test --locked --manifest-path scripts/ocr-test/Cargo.toml
CHROME_BIN=/path/to/chrome npm run test:watch
```

For the repeatable browser/media acceptance test on an isolated machine, set `VS_TEST_LIVEKIT_BIN` to a local LiveKit server binary, `CHROME_BIN` to Chromium, and run `bash scripts/local-acceptance.sh`. It generates a synthetic masked PNG and tone, refuses occupied service ports or an existing database, and cleans up its processes. Set `VS_TEST_LIVEKIT_NODE_IP` to the isolated IPv4 interface reachable by the test browser and RTC helper; do not use an externally exposed interface.

The Rust command uses Tesseract to verify the shared masking code with synthetic pixels. The watch test shows those masked pixels through LiveKit and checks the room, but neither test exercises native screen capture or Apple's Vision engine. On Linux, `scripts/linux-capture-test/run.sh` additionally checks the shared capture path with two synthetic windows on an isolated X11 desktop. The Mac-only `scripts/verify-mac-dmg.sh path/to/VibeStream.dmg` checks a mounted bundle and synthetic Vision recognition. Native privacy verification still needs the packaged app and a clean synthetic Cursor project.

## Optional restricted room and persistent chat

Set the same `DATABASE_URL` separately for the web and realtime processes and apply `apps/web/drizzle/0000_init.sql`, `0001_rooms.sql`, `0002_reviewed_replays.sql` and `0003_stream_lifecycle.sql` in order to a dedicated database. A new Compose database applies it automatically. When the database is configured, only registered rooms are joinable. From a private server terminal, `npm run room:admin -- private <room-slug>` creates a room or rotates its high-entropy access code. `open` instead allows anyone who can reach that room to join. The code belongs in the watch page's form, not in a URL, log or committed config. Never display the code or administration terminal in a shared window.

Video and realtime both check room access. Reloading the page requires re-entering the code. Changing a code blocks new joins, but doesn't disconnect existing viewers or invalidate issued video tokens. For immediate containment, stop broadcasting and use a new room slug with a new code. This local feature is not account-based authentication or a public deployment. PostgreSQL keeps up to 1,000 scrubbed chat messages per room; a new viewer receives the most recent 75. The server operator can remove history with `room:admin -- clear-chat <room-slug>`; restart realtime to clear any active in-memory snapshots. Keep storage private and use a disposable database for `VS_SYNTHETIC_TEST_DB=1 npm run test:room-access`.

To name a registered stream, run `npm run stream:metadata -- ROOM PROFILE_HANDLE "DISPLAY NAME" "STREAM TITLE"`. This does not change room access. The directory lists metadata only for registered open rooms. Its Live badge requires a recent publisher capture signal and drops when the publisher disconnects or the signal expires. This local operator command does not create sign-in accounts or expose private profiles.

## Optional Redis live state and voting

Start Redis with `docker compose up -d redis`. Set `REDIS_URL=redis://127.0.0.1:6379` on the realtime service; use a distinct `VS_REDIS_NAMESPACE` per isolated environment. The hub saves scrubbed co-prompts and votes for one hour after the last update, publishes an expiring live-state record, and applies a five-second per-connection message limit. State is not a user identity: reconnecting creates a new viewer identity. A restarted hub recovers the queue from Redis, but does not pretend its prior broadcaster is still connected. An unavailable Redis blocks new connections when explicitly configured. The realtime hub is still single-instance; this is not distributed WebSocket fan-out or a replacement for account-level rate limiting. To test against disposable Redis, set `VS_SYNTHETIC_TEST_REDIS=1` and run `npm run test:redis-live`.

## Opt-in workspace sidecar and co-prompts

Automatic sharing starts off on each stream. The broadcaster can enable it for one absolute local Git workspace with exact tracked file paths. The sidecar compares allowed local text files with their committed versions, masks detected secrets before sending (including recognized credential fields in parsed JS/TS), omits unchanged context, and rejects ignored, restricted, binary, or linked files. It previews what scope was enabled, not every future hunk. Only enable files where sharing all future changes and deletions is acceptable.

An optional `vibestream-events.jsonl` file in that workspace can carry new, opt-in prompt, status and build events from a local tool. VibeStream does not read editor histories or clipboard contents. `npm run telemetry:local -- /absolute/git-root init` makes a private event feed. A local tool can pipe one explicitly shared prompt into `npm run telemetry:local -- /absolute/git-root prompt "Local model"`; invoke `status "Running Build"` or `build-succeeded` after the corresponding action occurs. The command masks before writing, never sends anything itself, and does not execute the prompt or any build. Enable the dedicated feed in the Broadcaster to share new events. There is no automatic access to a named AI agent history. Existing rows are ignored on enable. The host can also accept and copy the top co-prompt without executing it. Native clipboard write must still be checked on macOS. Run `npm run test:workspace` against generated fixtures.

#### Optional Cursor prompt sharing

VibeStream provides a local adapter for Cursor's documented [`beforeSubmitPrompt` hook](https://cursor.com/docs/hooks). Nothing is installed or enabled by default. To try it on an authorized synthetic workspace, initialize the local feed using the CLI above and add `vibestream-events.jsonl` to that workspace's local Git excludes before testing. In an existing project-level `.cursor/hooks.json`, add the following hook without replacing unrelated hooks. Use absolute paths to Node, the trusted VibeStream checkout (with `npm ci` completed), and the selected Git root:

```json
{
  "version": 1,
  "hooks": {
    "beforeSubmitPrompt": [
      {
        "command": "'/absolute/path/to/node' '/absolute/path/to/VibeStream/scripts/cursor-prompt-hook.mjs' --workspace '/absolute/path/to/synthetic-git-root'"
      }
    ]
  }
}
```

Only a single-root event for that selected workspace with `[vibestream-share]` on its own first line and no attachments is eligible. The adapter stores only the scrubbed text after that line and a scrubbed model label. It does not edit or block the Cursor prompt, read the transcript, send network requests, or publish events itself. Turn on the dedicated feed in the Broadcaster to share new events. Remove the hook and turn off the feed to stop. Pattern-based redaction does not identify every private string; do not mark a prompt containing real secrets or private code. The documented hook payload and full local delivery path were tested with synthetic input; Cursor itself was not run as part of those checks. Status/build bookmarks remain explicit CLI events.


## Optional reviewed narration

The Broadcaster can play one explicitly reviewed, local 48 kHz mono PCM16 WAV to connected viewers. It is off by default, never opens a microphone or system audio device, and is not included in a local video recording. Viewers may need to click **Enable broadcast audio**. A privacy card or stalled video stops the narration; it does not resume automatically. This is file playback, not live microphone capture. An experimental microphone control is hidden unless the native process starts with `VS_EXPERIMENTAL_MICROPHONE=1`. Its LiveKit transport was checked with generated PCM only. It requires explicit selection of a non-default device, gives an eight-second window to refocus the shared app, and stops on privacy or source loss without automatically resuming. Audio is not scrubbed or recorded. Do not enable it for real use until the packaged OS permission, explicit device selection, and panic/Cursor interaction have been verified.

## Optional editor Focus Guard (unverified on Cursor)

The local extension in `tools/editor-guard` is written for the VS Code APIs. It must be enabled by the broadcaster in exactly one trusted local Git workspace. Its local signal contains only a session ID, clock, focus generation and safety bit. It does not read source text, send filenames, read clipboard data or contact a server. Pair its real `focus.json` with the Broadcaster and select only the corresponding editor window. A stale or missing signal, restricted buffer, unknown path, or lost window focus causes a generated **Private window** card. This policy does not inspect every visible editor pane or terminal panel; share only a dedicated single-editor window without side-by-side editors, proprietary text, terminal output or popups. The focus policy and X11 focus lookup have isolated tests; the VS Code/Cursor extension UI and native app pairing have not been exercised on a Mac. Separately opt in with **VibeStream: Enable Editor Paste Guard**. It checks the clipboard only when you use the bound editor paste shortcut, refuses recognized secrets, and marks the focused editor private for at least three seconds. It never stores or transmits the clipboard. It does not monitor terminals, other apps, context-menu paste, direct text insertion, or alternate keybindings.

## Local snapshot export

`npm run snapshot:local -- /absolute/git-root output.zip exact-file [exact-file...]` creates a local ZIP from explicitly selected files. It skips binary, restricted, ignored, linked, untracked, and out-of-workspace files, and masks detected secrets in eligible text. The output does not overwrite an existing ZIP. Review its contents before passing it on. Nothing is uploaded automatically. A registered private room can serve a reviewed ZIP as described below.

### Hand off a reviewed archive to a private room

Set `VS_ASSET_DIRECTORY` (an absolute read-only directory outside the public web root) and a private random `VS_ASSET_SIGNING_KEY` of at least 32 characters on the web server. With an already-registered **private** room, the host or server operator can review the ZIP before placing it in `<asset-directory>/<room-slug>/snapshot.zip`. An optional already-reviewed H.264 MP4 can go alongside it as `replay.mp4`. Do not use original unmasked screen recordings. Place `chapters.json` (use `[]` when there are no chapters) next to the MP4, as an array of `{ "kind": "build_succeeded", "label": "Build passed", "offsetSeconds": 42 }` entries. After reviewing the MP4 and chapters, run `npm run replay:register -- --reviewed <room-slug>` on the server with `DATABASE_URL` and `VS_ASSET_DIRECTORY` set. The replay is matched against a stored SHA-256 fingerprint and the room serves the chapter list from Postgres. A replaced video is not served until it is separately reviewed and registered. The room will offer the eligible snapshot and registered replay to authorized viewers only. The Broadcaster can opt in to a local draft while live, using FFmpeg on its executable path. Enter an absolute private folder outside the server asset directory, then select **Start local recording**. Select **Stop and save recording** before ending the broadcast. It samples the same scanned video sent to the publisher, without audio, up to 7,200 frames, and puts the MP4 and scrubbed prompt/build chapter offsets together for review. Timing is relative to retained frames, so gaps in capture are compressed. The latest 30 seconds of retained frames are buffered in memory and reach the local encoder only after aging out or when you explicitly save. This is a local recording buffer, not delayed livestream delivery. Stopping without saving drops the buffered tail; interrupted sessions may leave an explicitly unfinalized older draft. Delete it, do not stage it. Nothing is uploaded automatically. A host or server operator still reviews both files before staging them for playback.

Treat generated asset URLs like temporary passwords: don't log them or share them. They expire after one minute for ZIPs and 30 minutes for video. Removing the asset revokes access to new reads. To invalidate all outstanding asset URLs, rotate `VS_ASSET_SIGNING_KEY`; rotating a room code alone does not revoke minted asset URLs. Keep host-controlled files immutable while being served and use a new room slug for a different set of viewers.
