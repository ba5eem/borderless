#!/usr/bin/env bash
# Builds the app for the iOS Simulator and screenshots every screen on several devices.
# Runs on macOS with Xcode (GitHub's macos runners, or your Mac). Usage: bash ios/scripts/screenshots.sh OUT
# For the App Store (ios/scripts/appstore.mjs frames them), pick the devices, screens and launch
# arguments: SHOT_DEVICES="iPhone 16 Pro Max;iPad Pro 13" SHOT_SCREENS="discover pulse" SHOT_ARGS="-demoData"
set -euo pipefail
cd "$(dirname "$0")/.."
OUT="${1:-build/screens}"; mkdir -p "$OUT"
mkdir -p build
APP="build/dd/Build/Products/Release-iphonesimulator/BorderlessPulse.app"
if [ -d "$APP" ] && [ -n "${SHOT_REUSE:-}" ]; then :; elif ! xcodebuild -project BorderlessPulse.xcodeproj -scheme BorderlessPulse -sdk iphonesimulator -configuration Release \
  -derivedDataPath build/dd -destination 'generic/platform=iOS Simulator' build CODE_SIGNING_ALLOWED=NO > build/xcodebuild.log 2>&1; then
  cp build/xcodebuild.log "$OUT/" || true
  # One annotation per compiler error, so CI shows them on the right lines.
  grep -E '^/.+:[0-9]+:[0-9]+: error: ' build/xcodebuild.log | sort -u | head -n 60 | while IFS= read -r line; do
    f=${line%%:*}; rest=${line#*:}; l=${rest%%:*}; rest=${rest#*:}; c=${rest%%:*}; msg=${line#*error: }
    echo "::error file=${f#"$GITHUB_WORKSPACE"/},line=$l,col=$c::$msg"
  done
  tail -n 30 build/xcodebuild.log
  exit 1
fi
BUNDLE=dev.cyclebyte.borderless.pulse
# Smallest to largest: 375 pt (SE), ~393 pt, ~440 pt (Pro Max), iPad mini (744 pt).
IFS=';' read -r -a DEVICES <<< "${SHOT_DEVICES:-iPhone SE;iPhone 16 \\(;iPhone 16 Pro Max;iPad mini}"
read -r -a SCREENS <<< "${SHOT_SCREENS:-discover pulse watchlist opportunities applications intelligence company:gitlab company:stripe}"
read -r -a ARGS <<< "${SHOT_ARGS:-}"
for want in "${DEVICES[@]}"; do
  UDID=$(xcrun simctl list devices available | grep -E "^\s+${want}" | head -n1 | grep -oE '[0-9A-F-]{36}' || true)
  [ -n "$UDID" ] || { echo "no simulator for $want"; continue; }
  NAME=$(echo "$want" | tr -d '\\(' | sed 's/ *$//' | tr ' ' '-')
  # The App Store wants exact sizes: say which device and size each one is.
  echo "$NAME: $(xcrun simctl list devices available | grep -F "$UDID" | sed 's/ (.*//' | xargs)"
  xcrun simctl boot "$UDID" || true
  xcrun simctl bootstatus "$UDID" -b
  xcrun simctl status_bar "$UDID" override --time 9:41 --batteryState charged --batteryLevel 100 --cellularBars 4 || true
  xcrun simctl install "$UDID" "$APP"
  DATA=$(xcrun simctl get_app_container "$UDID" "$BUNDLE" data)
  for s in "${SCREENS[@]}"; do
    for attempt in 1 2; do
      xcrun simctl terminate "$UDID" "$BUNDLE" 2>/dev/null || true
      sleep 2
      rm -f "$DATA/Documents/screenshot-ready"
      PID=$(xcrun simctl launch "$UDID" "$BUNDLE" -screen "$s" ${ARGS[@]+"${ARGS[@]}"} | grep -oE '[0-9]+$' || true)
      # The app writes this file once the data is loaded and the screen is chosen (up to 2 minutes).
      for _ in $(seq 1 120); do [ -f "$DATA/Documents/screenshot-ready" ] && break; sleep 1; done
      # Let navigation, the company detail and fonts settle. iPadOS can show a stale launch
      # snapshot for a few seconds after a relaunch, so wait, shoot, wait and shoot again.
      sleep 8
      xcrun simctl io "$UDID" screenshot "$OUT/${NAME}_${s/:/-}.png"
      sleep 6
      xcrun simctl io "$UDID" screenshot "$OUT/${NAME}_${s/:/-}.png"
      # Good when the data loaded and the same process is still running.
      if [ -f "$DATA/Documents/screenshot-ready" ] && xcrun simctl spawn "$UDID" launchctl list | awk -v p="$PID" '$1 == p { f = 1 } END { exit !f }'; then break; fi
      echo "::warning::$NAME $s attempt $attempt: ready=$([ -f "$DATA/Documents/screenshot-ready" ] && echo yes || echo no) pid=$PID"
      xcrun simctl spawn "$UDID" launchctl list | grep -i borderless || true
      ls -t ~/Library/Logs/DiagnosticReports 2>/dev/null | grep -i borderless | head -n 3 || true
    done
  done
  xcrun simctl shutdown "$UDID" || true
done
ls -la "$OUT"
