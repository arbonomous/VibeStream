#!/usr/bin/env bash
# local browser/media acceptance with synthetic data only. Single-machine service ports.
set -euo pipefail
cd "$(dirname "$0")/.."
for cmd in node npm cargo ffmpeg ffprobe curl tesseract; do command -v "$cmd" >/dev/null || { printf 'Missing %s\n' "$cmd" >&2; exit 2; }; done
if [[ ! -x ${CHROME_BIN:-/usr/bin/google-chrome} || ! -x ${VS_TEST_LIVEKIT_BIN:-} || -z ${VS_TEST_LIVEKIT_NODE_IP:-} ]]; then
  printf '%s\n' 'Set CHROME_BIN, VS_TEST_LIVEKIT_BIN, and VS_TEST_LIVEKIT_NODE_IP (the isolated IPv4 test interface).' >&2; exit 2
fi
if [[ -n ${DATABASE_URL:-} ]]; then
  printf '%s\n' 'Unset DATABASE_URL; this harness will not use an existing external database.' >&2; exit 2
fi
export CHROME_BIN=${CHROME_BIN:-/usr/bin/google-chrome}
export VS_TEST_RECORDING=1
export VS_LOCAL_DEV=1
export VS_WEB_API=http://127.0.0.1:3000
export VS_LIVEKIT_URL=ws://${VS_TEST_LIVEKIT_NODE_IP:-127.0.0.1}:7880
export VS_REALTIME_URL=ws://127.0.0.1:8787
export VS_PUBLISHER_TOKEN=dev-publisher-token
export VS_INGEST_TOKEN=dev-ingest-token
export PUBLISHER_TOKEN=dev-publisher-token
export INGEST_TOKEN=dev-ingest-token
export LIVEKIT_API_KEY=devkey
export LIVEKIT_API_SECRET=vibestream-local-dev-only-not-for-exposure
export NEXT_PUBLIC_LIVEKIT_URL=ws://${VS_TEST_LIVEKIT_NODE_IP:-127.0.0.1}:7880
export NEXT_PUBLIC_REALTIME_URL=ws://127.0.0.1:8787
export PORT=8787
export REALTIME_HOST=127.0.0.1
export VS_ASSET_DIRECTORY=
export VS_ASSET_SIGNING_KEY=
export REDIS_URL=
for port in 3000 7880 7881 8787 1420; do
  if node --input-type=module -e 'import {connect} from "node:net"; const s=connect(Number(process.argv[1]),"127.0.0.1"); s.on("connect",()=>{s.end();process.exit(0)}); s.on("error",()=>process.exit(1));' "$port"; then
    printf 'Port %s is in use. This test will not use a running service.\n' "$port" >&2; exit 2
  fi
done
scratch=$(mktemp -d)
children=()
cleanup(){
  for pid in "${children[@]}"; do kill -KILL "$pid" 2>/dev/null || true; done
  for pid in "${children[@]}"; do wait "$pid" 2>/dev/null || true; done
  rm -rf "$scratch"
}
trap cleanup EXIT
export VS_TEST_MASKED_OUTPUT="$scratch/masked.png"
export VS_TEST_AUDIO_WAV="$scratch/tone.wav"
cargo test --locked --manifest-path scripts/ocr-test/Cargo.toml
ffmpeg -v error -f lavfi -i 'sine=frequency=440:duration=12:sample_rate=48000' -ac 1 -c:a pcm_s16le "$VS_TEST_AUDIO_WAV"
# Reachable from the test browser and native RTC library. Keep services in an isolated test host.
node_ip=${VS_TEST_LIVEKIT_NODE_IP:-127.0.0.1}
if [[ ! $node_ip =~ ^[0-9.]+$ ]]; then printf '%s\n' 'Use an IPv4 test address.' >&2; exit 2; fi
sed -e "s/^  node_ip:.*/  node_ip: $node_ip/" -e "s/^  - .*0\.0\.0\.0.*/  - \"$node_ip\"/" livekit.yaml > "$scratch/livekit.yaml"
npm run build
"$VS_TEST_LIVEKIT_BIN" --config "$scratch/livekit.yaml" > "$scratch/livekit.log" 2>&1 & children+=("$!")
node apps/realtime/dist/server.js > "$scratch/realtime.log" 2>&1 & children+=("$!")
(cd apps/web; exec ../../node_modules/.bin/next start -p 3000 -H 127.0.0.1) > "$scratch/web.log" 2>&1 & children+=("$!")
(cd apps/desktop-companion; if [[ -x node_modules/.bin/vite ]]; then exec ./node_modules/.bin/vite preview --host 127.0.0.1 --port 1420; else exec ../../node_modules/.bin/vite preview --host 127.0.0.1 --port 1420; fi) > "$scratch/desktop.log" 2>&1 & children+=("$!")
for url in http://127.0.0.1:3000 http://127.0.0.1:8787/healthz http://127.0.0.1:1420 "http://$node_ip:7880"; do
  for _ in {1..50}; do if curl -fsS -o "$scratch/health" "$url" 2> "$scratch/curl.log"; then break; fi; sleep 0.2; done
  if ! curl -fsS -o "$scratch/health" "$url"; then tail -n 20 "$scratch/"*.log; exit 1; fi
done
if ! npm run test:watch; then
  tail -n 24 "$scratch/livekit.log" "$scratch/web.log" "$scratch/realtime.log"
  exit 1
fi
