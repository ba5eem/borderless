#!/usr/bin/env bash
# Assembles a self-contained copy of the mockup (with the shared web/ modules and the data
# snapshot) in the folder given, for hosting or sharing. Usage: bash design/mobile/build.sh OUT
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; ROOT="$(cd "$HERE/../.." && pwd)"; OUT="$1"
[ -f "$HERE/data/pulse.json" ] || bash "$HERE/snapshot.sh"
rm -rf "$OUT"; mkdir -p "$OUT/web/fonts"
cp "$HERE"/{index.html,app.html} "$OUT/"
sed 's#\.\./\.\./dist/web/#./web/#g' "$HERE/mobile.js" > "$OUT/mobile.js"
sed 's#\.\./\.\./web/#./web/#g' "$HERE/mobile.css" > "$OUT/mobile.css"
node "$ROOT/scripts/build-web.ts" > /dev/null   # the browser needs the JavaScript of web/*.ts
cp "$ROOT"/dist/web/{dom.js,filters.js,categories.js,seeker.js,facts.js} "$OUT/web/"
cp "$ROOT"/web/fonts/*.woff2 "$OUT/web/fonts/"
cp -r "$HERE/data" "$OUT/data"
echo "$OUT"
