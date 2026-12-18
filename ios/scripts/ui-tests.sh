#!/usr/bin/env bash
# Runs the UI tests (ios/BorderlessPulseUITests) in a Simulator and keeps their screenshots.
# Runs on macOS with Xcode.
#   bash ios/scripts/ui-tests.sh [OUT] [DEVICE]   (OUT default build/ui-tests; DEVICE a simulator name, default the first iPhone)
# OUT gets the log, the .xcresult (open it in Xcode to see each test's screenshots) and, with
# Xcode 16 or newer, the screenshots as PNG files in OUT/screens. LiveDataTests reads the live
# API, so it is left out here; it runs when you test on your own phone.
set -euo pipefail
cd "$(dirname "$0")/.."
OUT="${1:-build/ui-tests}"; WANT="${2:-iPhone}"; mkdir -p "$OUT"
UDID=$(xcrun simctl list devices available | grep -E "^\s+${WANT}" | head -n1 | grep -oE '[0-9A-F-]{36}' || true)
[ -n "$UDID" ] || { echo "no simulator matching $WANT" >&2; exit 1; }
rm -rf "$OUT/ui-tests.xcresult" "$OUT/screens"
status=0
xcodebuild -project BorderlessPulse.xcodeproj -scheme BorderlessPulse -destination "id=$UDID" -derivedDataPath build/dd-ui-tests \
  -only-testing:BorderlessPulseUITests -skip-testing:BorderlessPulseUITests/LiveDataTests \
  -resultBundlePath "$OUT/ui-tests.xcresult" test CODE_SIGNING_ALLOWED=NO > "$OUT/xcodebuild-ui-tests.log" 2>&1 || status=$?
if [ "$status" -ne 0 ]; then
  # One annotation per failure, so CI shows them on the right lines.
  grep -E '^/.+:[0-9]+: error: |^/.+:[0-9]+:[0-9]+: error: ' "$OUT/xcodebuild-ui-tests.log" | sort -u | head -n 60 | while IFS= read -r line; do
    f=${line%%:*}; rest=${line#*:}; l=${rest%%:*}; msg=${line#*error: }
    echo "::error file=${f#"$GITHUB_WORKSPACE"/},line=$l::$msg"
  done
  tail -n 60 "$OUT/xcodebuild-ui-tests.log"
fi
mkdir -p "$OUT/screens"
xcrun xcresulttool export attachments --path "$OUT/ui-tests.xcresult" --output-path "$OUT/screens" > /dev/null 2>&1 \
  && echo "screenshots in $OUT/screens" || echo "screenshots: open $OUT/ui-tests.xcresult in Xcode"
grep -E "Executed [0-9]+ tests" "$OUT/xcodebuild-ui-tests.log" | tail -n 1 || true
exit "$status"
