#!/usr/bin/env bash
# Isolated LiveKit two-viewer media acceptance wrapper using pinned LiveKit image & docker0 interface.
set -euo pipefail
cd "$(dirname "$0")/.."
scratch=$(mktemp -d)
cid=""
cleanup() {
  if [[ -n $cid ]]; then
    docker rm -f "$cid" >/dev/null 2>&1 || true
  fi
  rm -rf "$scratch"
}
trap cleanup EXIT
if [[ -z ${VS_TEST_LIVEKIT_BIN:-} ]]; then
  command -v docker >/dev/null || { printf 'Missing docker (or set VS_TEST_LIVEKIT_BIN)\n' >&2; exit 2; }
  docker image inspect livekit/livekit-server:v1.14.0 >/dev/null 2>&1 || docker pull livekit/livekit-server:v1.14.0
  cid=$(docker create livekit/livekit-server:v1.14.0)
  docker cp "$cid:/livekit-server" "$scratch/livekit-server"
  docker rm "$cid" >/dev/null
  cid=""
  chmod +x "$scratch/livekit-server"
  export VS_TEST_LIVEKIT_BIN="$scratch/livekit-server"
fi
if [[ -z ${VS_TEST_LIVEKIT_NODE_IP:-} ]]; then
  node_ip=$(ip -4 -o addr show docker0 2>/dev/null | awk '{split($4,a,"/"); print a[1]; exit}')
  if [[ -z $node_ip ]]; then
    printf '%s\n' 'Set VS_TEST_LIVEKIT_NODE_IP to an isolated non-external IPv4 test interface.' >&2
    exit 2
  fi
  export VS_TEST_LIVEKIT_NODE_IP="$node_ip"
fi
export VS_TEST_PCM_MIC=${VS_TEST_PCM_MIC:-1}
export VS_TEST_FAULT=${VS_TEST_FAULT:-malformed}
bash scripts/local-acceptance.sh
