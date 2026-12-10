#!/usr/bin/env bash
# For an isolated macOS host after build-mac-dmg.sh. Does not grant permissions,
# launch a capture, install on the host, upload the DMG, or start a real stream.
set -euo pipefail
cd "$(dirname "$0")/.."
if [ "$(uname -s)" != Darwin ] || [ "$#" -ne 1 ]; then
  printf 'Usage on macOS: %s path/to/VibeStream.dmg\n' "$0" >&2
  exit 1
fi
image="$1"
scratch=$(mktemp -d)
mount_dir="$scratch/mount"
mkdir "$mount_dir"
mounted=0
finish() {
  if [ "$mounted" -eq 1 ]; then hdiutil detach "$mount_dir" -quiet || return; fi
  rm -rf "$scratch"
}
trap finish EXIT
hdiutil attach "$image" -readonly -nobrowse -mountpoint "$mount_dir" -quiet
mounted=1
app='VibeStream Broadcaster.app'
# A scratch application folder models dragging the bundle out of the DMG.
mkdir -p "$scratch/Applications"
ditto "$mount_dir/$app" "$scratch/Applications/$app"
bundle="$scratch/Applications/$app/Contents"
entry=$(/usr/libexec/PlistBuddy -c 'Print CFBundleExecutable' "$bundle/Info.plist")
test -x "$bundle/MacOS/$entry"
runtime="$bundle/Resources/runtime"
test -x "$runtime/vision-ocr"
test -x "$runtime/node"
(
  cd "$runtime"
  ./node --input-type=module -e 'await import("@livekit/rtc-node"); await import("pngjs"); await import("ws"); await import("@vibestream/redaction-core/source");'
)
"$runtime/vision-ocr" < scripts/ocr-test/fixture.png > "$scratch/ocr.tsv"
grep -q AKIAIOSFODNN7EXAMPLE "$scratch/ocr.tsv"
printf '%s\n' 'PASS: DMG mounted, bundle copied, native modules loaded and bundled Vision recognized the synthetic control. No screen capture was attempted.'
