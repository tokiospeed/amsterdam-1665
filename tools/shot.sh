#!/bin/zsh
# Screenshot helper: renders a URL in headless Chromium and writes a PNG.
# usage: shot.sh <name> <query-string> [width] [height] [wait-ms]
set -e
NAME="$1"
QUERY="$2"
W="${3:-1600}"
H="${4:-1000}"
WAIT="${5:-2600}"
OUT="/private/var/folders/cc/885c3sg54797tks4m7cdnqc40000gn/T/opencode/shots"
mkdir -p "$OUT"
"/Applications/Chromium.app/Contents/MacOS/Chromium" \
  --headless=new \
  --disable-gpu \
  --hide-scrollbars \
  --force-device-scale-factor=1 \
  --window-size="${W},${H}" \
  --virtual-time-budget="${WAIT}" \
  --screenshot="${OUT}/${NAME}.png" \
  "http://localhost:5173/${QUERY}" 2>/dev/null || true
echo "${OUT}/${NAME}.png"
