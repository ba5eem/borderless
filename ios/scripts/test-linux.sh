#!/usr/bin/env bash
# Runs the iOS unit tests that need no Apple framework (rules, models, the store, research
# parsing) with Swift on Linux, so every pull request checks them without a Mac. The full suite,
# in the Simulator, is ios/scripts/test.sh. Needs swift on PATH.
# Builds a throwaway Swift package from the app's portable files and the tests, plus stand-ins
# for the two pieces that need Apple frameworks: the keychain and the signed-in account.
set -euo pipefail
IOS="$(cd "$(dirname "$0")/.." && pwd)"
PKG="$(mktemp -d)"
trap 'rm -rf "$PKG"' EXIT
mkdir -p "$PKG/Sources/BorderlessPulse" "$PKG/Tests"
for f in Rules Seeker Models Categories Store Research Launch; do ln -s "$IOS/BorderlessPulse/$f.swift" "$PKG/Sources/BorderlessPulse/$f.swift"; done
ln -s "$IOS/BorderlessPulseTests" "$PKG/Tests/BorderlessPulseTests"
cat > "$PKG/Sources/BorderlessPulse/LinuxStandIns.swift" <<'SWIFT'
@_exported import FoundationNetworking
import Observation
/// Account.swift and its keychain need Apple's Security framework: stand-ins with what Store and Research read.
enum Keychain { static func get(_ name: String) -> String? { nil } }
@MainActor @Observable final class Account { var isAdmin = false }
SWIFT
cat > "$PKG/Package.swift" <<'SWIFT'
// swift-tools-version:5.10
import PackageDescription
let package = Package(name: "BorderlessPulse", targets: [
  .target(name: "BorderlessPulse"),
  .testTarget(name: "BorderlessPulseTests", dependencies: ["BorderlessPulse"], exclude: ["Fixtures"]),
])
SWIFT
cd "$PKG"
# A few lines when all is well, all of the output when not: a failed assertion can take several lines (#383).
ok=1
swift test > "$PKG/log" 2>&1 || ok=0
grep -q "with 0 failures" "$PKG/log" && ! grep -q "error:" "$PKG/log" || ok=0
if [ "$ok" = 0 ]; then cat "$PKG/log"; exit 1; fi
grep -E "Executed [0-9]+ tests" "$PKG/log"
