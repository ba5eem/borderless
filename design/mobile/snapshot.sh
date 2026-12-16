#!/usr/bin/env bash
# Saves a snapshot of the live Borderless API into design/mobile/data/ so the mockup runs on
# real data without a server. Usage: bash design/mobile/snapshot.sh [base-url]
set -euo pipefail
BASE="${1:-https://borderless.cyclebyte.dev}"
OUT="$(cd "$(dirname "$0")" && pwd)/data"
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
rm -rf "$OUT/co"; mkdir -p "$OUT/co"
curl -fsS "$BASE/api/pulse" -o "$OUT/pulse.json"
curl -fsS "$BASE/api/open" -o "$OUT/open.json"
curl -fsS "$BASE/api/labels" -o "$OUT/labels.json"
# Company detail (the profile screen) for every company with a job board or careers page.
python3 -I -c 'import json,sys; print("\n".join(c["id"] for c in json.load(open(sys.argv[1]))["companies"]))' "$OUT/pulse.json" |
  xargs -P 8 -I{} curl -fsS "$BASE/api/companies/{}" -o "$TMP/{}.json"
# Grouped by the id's first character, so the mockup ships about 36 files instead of 460.
python3 -I - "$TMP" "$OUT/co" <<'PY'
import json, os, sys
src, dst = sys.argv[1], sys.argv[2]
groups = {}
for f in os.listdir(src):
    groups.setdefault(f[0], {})[f[:-5]] = json.load(open(os.path.join(src, f)))
for k, v in groups.items():
    json.dump(v, open(os.path.join(dst, k + '.json'), 'w'), separators=(',', ':'))
PY
du -sh "$OUT"
