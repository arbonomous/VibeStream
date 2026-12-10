#!/usr/bin/env bash
# Real-window capture on an isolated Linux X11 desktop. Requires Xvfb, xfwm4,
# wmctrl, xprop, setsid, Chromium, Tesseract, cargo, and libxcb development files.
set -euo pipefail
cd "$(dirname "$0")/../.."
if [[ $(uname -s) != Linux ]]; then echo 'This test needs Linux'; exit 1; fi
out=${1:-/tmp/vibestream-linux-window.png}
if [[ $out != /* ]]; then out="$PWD/$out"; fi
export CHROME_BIN=${CHROME_BIN:-/usr/bin/google-chrome}
if [[ ${VS_TEST_X11:-} != 1 ]]; then
  cargo build --locked --manifest-path scripts/linux-capture-test/Cargo.toml
  if command -v dbus-run-session >/dev/null 2>&1; then
    exec dbus-run-session -- xvfb-run -a -s '-screen 0 1600x1000x24' env VS_TEST_X11=1 bash scripts/linux-capture-test/run.sh "$out"
  fi
  exec xvfb-run -a -s '-screen 0 1600x1000x24' env VS_TEST_X11=1 bash scripts/linux-capture-test/run.sh "$out"
fi
scratch=$(mktemp -d)
wm=''; a=''; b=''
cleanup() {
  code=$?
  for pid in "$a" "$b" "$wm"; do
    if [[ -n $pid ]]; then kill -TERM -- "-$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true; kill -KILL -- "-$pid" 2>/dev/null || true; fi
  done
  rm -rf "$scratch"
  exit "$code"
}
trap cleanup EXIT
setsid xfwm4 --compositor=off > "$scratch/wm.log" 2>&1 & wm=$!
cp scripts/ocr-test/fixture.png "$scratch/fixture.png"
printf '%s\n' '<title>VibeStream Selected Fixture</title><body style="margin:0;background:#fafafa"><img src="fixture.png" alt="Synthetic fixture"></body>' > "$scratch/selected.html"
printf '%s\n' '<title>VibeStream Other Fixture</title><body style="margin:0;background:#ff1155;font:bold 32px monospace">OTHER WINDOW MARKER</body>' > "$scratch/other.html"
chrome_args=(--disable-gpu --no-first-run --no-default-browser-check)
if [[ ${VS_TEST_DISABLE_BROWSER_SANDBOX:-} == 1 ]]; then
  chrome_args+=(--no-sandbox)
fi
setsid "$CHROME_BIN" "${chrome_args[@]}" --window-size=656,368 --window-position=25,30 \
  --user-data-dir="$scratch/selected-profile" --app="file://$scratch/selected.html" > "$scratch/selected.log" 2>&1 & a=$!
setsid "$CHROME_BIN" "${chrome_args[@]}" --window-size=620,280 --window-position=795,520 \
  --user-data-dir="$scratch/other-profile" --app="file://$scratch/other.html" > "$scratch/other.log" 2>&1 & b=$!
selected=''; other=''
for _ in {1..30}; do
  entries=$(wmctrl -l 2>/dev/null || true)
  selected=$(awk '/VibeStream Selected Fixture/{print $1; exit}' <<< "$entries")
  other=$(awk '/VibeStream Other Fixture/{print $1; exit}' <<< "$entries")
  if [[ -n $selected && -n $other ]]; then break; fi
  sleep 0.4
done
[[ -n $selected && -n $other ]]
# xcap 0.3's Linux accessor reads the legacy STRING form of WM_NAME.
xprop -id "$selected" -f WM_NAME 8s -set WM_NAME 'VibeStream Selected Fixture'
xprop -id "$other" -f WM_NAME 8s -set WM_NAME 'VibeStream Other Fixture'
wmctrl -ia "$selected"
sleep 0.2
scripts/linux-capture-test/target/debug/vibestream-linux-capture-test 'VibeStream Selected Fixture' 'VibeStream Other Fixture' "$out" "$scratch"
tesseract "$out" "$scratch/result" 2> "$scratch/ocr.log"
grep -q 'SYNTHETIC FRAME ONLY' "$scratch/result.txt"
if grep -qE 'AKIAIOSFODNN7EXAMPLE|OTHER WINDOW MARKER' "$scratch/result.txt"; then
  echo 'A synthetic token or the other window marker appeared in the capture.' >&2
  exit 1
fi
printf 'PASS: selected control visible; fake key and other window marker not recognized. Output: %s\n' "$out"
