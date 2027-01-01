#!/usr/bin/env bash
# Runs the iOS unit tests that need no Apple framework (rules, models, the store, research
# parsing) with Swift on Linux, so every pull request checks them without a Mac. The full suite,
# in the Simulator, is ios/scripts/test.sh. Needs swift on PATH.
# Builds a throwaway Swift package from the app's portable files and the tests, plus a stand-in
# for the one piece that needs an Apple framework: the keychain.
set -euo pipefail
IOS="$(cd "$(dirname "$0")/.." && pwd)"
PKG="$(mktemp -d)"
trap 'rm -rf "$PKG"' EXIT
mkdir -p "$PKG/Sources/BorderlessPulse" "$PKG/Tests"
for f in Rules Seeker Models Categories Store Saved Research Dedupe Facts Evidence Http Account Launch; do ln -s "$IOS/BorderlessPulse/$f.swift" "$PKG/Sources/BorderlessPulse/$f.swift"; done
ln -s "$IOS/BorderlessPulseTests" "$PKG/Tests/BorderlessPulseTests"
cat > "$PKG/Sources/BorderlessPulse/LinuxStandIns.swift" <<'SWIFT'
@_exported import FoundationNetworking
/// Keychain.swift needs Apple's Security framework: an empty one that keeps nothing.
struct Keychain: SecretStore {
    struct Failed: Error {}
    func get(_ name: String) -> String? { nil }
    func set(_ name: String, _ value: String) throws { throw Failed() }
    func delete(_ name: String) throws { throw Failed() }
}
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
