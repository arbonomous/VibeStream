#!/usr/bin/env bash
# Build locally on a Mac. No upload, release, or notarization.
set -euo pipefail
cd "$(dirname "$0")/.."
if [ "$(uname -s)" != Darwin ]; then
  printf '%s\n' 'The .dmg build requires a Mac with Xcode Command Line Tools, Rust, Node 22.12+, and npm.' >&2
  exit 1
fi
xcode-select -p >/dev/null
command -v cargo >/dev/null
command -v npm >/dev/null
node scripts/prepare-broadcaster-runtime.mjs
xcrun swiftc -O -o apps/desktop-companion/src-tauri/runtime/vision-ocr apps/desktop-companion/src-tauri/vision-ocr.swift
apps/desktop-companion/src-tauri/runtime/vision-ocr < scripts/ocr-test/fixture.png | grep -q AKIAIOSFODNN7EXAMPLE
npm run tauri -w apps/desktop-companion -- build --config src-tauri/tauri.bundle.json --bundles dmg --no-sign --ci -- --locked
