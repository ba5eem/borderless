#!/usr/bin/env bash
# Runs the unit tests (ios/BorderlessPulseTests) in an iPhone Simulator; the UI tests are ios/scripts/ui-tests.sh. Runs on macOS with Xcode.
#   bash ios/scripts/test.sh [OUT]   (OUT keeps the log and the .xcresult; default build/tests)
set -euo pipefail
cd "$(dirname "$0")/.."
OUT="${1:-build/tests}"; mkdir -p "$OUT"
UDID=$(xcrun simctl list devices available | grep -E '^\s+iPhone' | head -n1 | grep -oE '[0-9A-F-]{36}' || true)
[ -n "$UDID" ] || { echo "no iPhone simulator available" >&2; exit 1; }
rm -rf "$OUT/tests.xcresult"
if ! xcodebuild -project BorderlessPulse.xcodeproj -scheme BorderlessPulse -destination "id=$UDID" -derivedDataPath build/dd-tests \
  -only-testing:BorderlessPulseTests -resultBundlePath "$OUT/tests.xcresult" test CODE_SIGNING_ALLOWED=NO > "$OUT/xcodebuild-test.log" 2>&1; then
  # One annotation per failure or compiler error, so CI shows them on the right lines.
  grep -E '^/.+:[0-9]+: error: |^/.+:[0-9]+:[0-9]+: error: ' "$OUT/xcodebuild-test.log" | sort -u | head -n 60 | while IFS= read -r line; do
    f=${line%%:*}; rest=${line#*:}; l=${rest%%:*}; msg=${line#*error: }
    echo "::error file=${f#"$GITHUB_WORKSPACE"/},line=$l::$msg"
  done
  tail -n 60 "$OUT/xcodebuild-test.log"
  exit 1
fi
grep -E "Executed [0-9]+ tests" "$OUT/xcodebuild-test.log" | tail -n 1
