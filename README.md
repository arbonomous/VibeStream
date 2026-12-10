# VibeStream

Watch someone build software live. The macOS broadcaster sends a selected window to a LiveKit room. Viewers can chat, suggest prompts, and vote. The broadcaster can share a prompt or diff excerpt and mark a successful build without giving the app access to editor logs or the clipboard.

**OCR helps spot sensitive text; it cannot guarantee detection.** Only share a window with content you are willing to show. Do not use real credentials in a stream or in a privacy test.

## Local room

Requires Node.js 22+ and Docker Compose. From the repository:

```sh
npm ci
docker compose up -d livekit
npm run dev:realtime  # terminal 1
npm run dev:web       # terminal 2
```

Open `http://localhost:3000` and choose **Open watch room**. The default room is `frostridge-live`. Sample rooms are separate and do not open video or chat connections. No sign-in or paid service is required for local testing. Room history is held in memory, capped, and lost when the realtime service stops. Session chapters mark shared prompts and manual build events; they do not record or rewind video.

Only expose a secured deployment after setting private credentials, access controls, HTTPS/WSS, and browser-reachable LiveKit media ports. Loopback defaults are for one machine, not a remote stream. Knowing a room slug is not an access control. The Postgres and Redis containers are optional scaffolding; the local watch flow does not use them.

## macOS broadcaster

To build a drag-to-Applications DMG, use macOS with Xcode Command Line Tools, Rust, and Node.js 22+:

```sh
npm ci
npm run build:mac
```

The build packages Node.js, the native LiveKit client, and a helper that uses Apple's on-device Vision framework. Recipients of the DMG do not need Node, Rust, a source checkout, or Homebrew OCR. The DMG is an unsigned local build; signed and notarized distribution is not set up. The room services still need to be running separately. See [HANDOFF.md](./HANDOFF.md) for checks required before claiming a working native install.

For development, install Tesseract locally, then run `npm run tauri -w apps/desktop-companion -- dev`. Grant the app Screen Recording permission if macOS prompts and relaunch. Choose and allow a window, preview it, then press **Go live**. Open the same room slug in the watch page. **Panic stop** (or Command+Shift+X with the app focused) tears down publishing. Clearing panic does not restart the stream. Stop the stream before changing windows.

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

The Rust command uses Tesseract to verify the shared masking code with synthetic pixels. The watch test shows those masked pixels through LiveKit and checks the room, but neither test exercises native screen capture or Apple's Vision engine. On Linux, `scripts/linux-capture-test/run.sh` additionally checks the shared capture path with two synthetic windows on an isolated X11 desktop. The Mac-only `scripts/verify-mac-dmg.sh path/to/VibeStream.dmg` checks a mounted bundle and synthetic Vision recognition. Native privacy verification still needs the packaged app and a clean synthetic Cursor project.
