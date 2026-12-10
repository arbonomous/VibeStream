#!/usr/bin/env bash
# Isolated reviewed-replay and browser archive E2E harness with synthetic data only.
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ ${VS_SYNTHETIC_TEST_DB:-} != 1 || -z ${DATABASE_URL:-} ]]; then
  printf '%s\n' 'Set VS_SYNTHETIC_TEST_DB=1 and DATABASE_URL for a disposable synthetic database.' >&2
  exit 2
fi
for cmd in node npm ffmpeg curl git; do
  command -v "$cmd" >/dev/null || { printf 'Missing %s\n' "$cmd" >&2; exit 2; }
done
export CHROME_BIN=${CHROME_BIN:-/usr/bin/google-chrome}
if [[ ! -x $CHROME_BIN ]]; then
  printf 'Missing executable Chromium at %s\n' "$CHROME_BIN" >&2
  exit 2
fi
for port in 3000 8787; do
  if node --input-type=module -e 'import {connect} from "node:net"; const s=connect(Number(process.argv[1]),"127.0.0.1"); s.on("connect",()=>{s.end();process.exit(0)}); s.on("error",()=>process.exit(1));' "$port"; then
    printf 'Port %s is in use. This test will not use a running service.\n' "$port" >&2
    exit 2
  fi
done
if [[ ! -f apps/realtime/dist/server.js || ! -d apps/web/.next ]]; then
  npm run build
fi
scratch=$(mktemp -d)
children=()
cleanup() {
  for pid in "${children[@]}"; do kill -TERM "$pid" 2>/dev/null || true; done
  for pid in "${children[@]}"; do
    for _ in {1..10}; do
      if ! kill -0 "$pid" 2>/dev/null; then break; fi
      sleep 0.1
    done
    kill -KILL "$pid" 2>/dev/null || true
    wait "$pid" 2>/dev/null || true
  done
  rm -rf "$scratch"
}
trap cleanup EXIT
mkdir -m 0700 "$scratch/assets" "$scratch/repo"
ffmpeg -v error -f lavfi -i color=c=0x111827:s=640x360:d=4:r=24 -pix_fmt yuv420p -c:v libx264 -movflags +faststart "$scratch/replay.mp4"
printf 'synthetic snapshot fixture\n' > "$scratch/repo/hello.txt"
git -C "$scratch/repo" init -q
git -C "$scratch/repo" add hello.txt
node scripts/sanitized-snapshot.mjs "$scratch/repo" "$scratch/snapshot.zip" hello.txt
export VS_LOCAL_DEV=1
export VS_ASSET_DIRECTORY="$scratch/assets"
export VS_ASSET_SIGNING_KEY
VS_ASSET_SIGNING_KEY=$(node -e 'console.log(require("node:crypto").randomBytes(32).toString("hex"))')
export VS_TEST_REPLAY_MP4="$scratch/replay.mp4"
export VS_TEST_SNAPSHOT_ZIP="$scratch/snapshot.zip"
export VS_TEST_WEB_ORIGIN=http://127.0.0.1:3000
export VS_TEST_REALTIME_ORIGIN=ws://127.0.0.1:8787
export PORT=8787
export REALTIME_HOST=127.0.0.1
export INGEST_TOKEN=dev-ingest-token
export PUBLISHER_TOKEN=dev-publisher-token
export LIVEKIT_API_KEY=devkey
export LIVEKIT_API_SECRET=vibestream-local-dev-only-not-for-exposure
export NEXT_PUBLIC_REALTIME_URL=ws://127.0.0.1:8787
export NEXT_PUBLIC_LIVEKIT_URL=ws://127.0.0.1:7880
export REALTIME_ORIGINS=http://localhost:3000,http://127.0.0.1:3000
export REDIS_URL=
node apps/realtime/dist/server.js > "$scratch/realtime.log" 2>&1 &
children+=("$!")
(cd apps/web && exec ../../node_modules/.bin/next start -p 3000 -H 127.0.0.1) > "$scratch/web.log" 2>&1 &
children+=("$!")
for url in http://127.0.0.1:8787/healthz http://127.0.0.1:3000/api/streams; do
  for _ in {1..50}; do
    if curl -fsS -o "$scratch/health" "$url" 2> "$scratch/curl.log"; then break; fi
    sleep 0.2
  done
  if ! curl -fsS -o "$scratch/health" "$url"; then
    tail -n 30 "$scratch/"*.log
    exit 1
  fi
done
if ! npm run test:reviewed-replay; then
  tail -n 40 "$scratch/"*.log
  exit 1
fi
