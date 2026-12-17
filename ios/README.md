# Borderless Pulse for iPhone and iPad

A SwiftUI app over the same public API as the web app (`https://borderless.cyclebyte.dev`).
The web app's five areas as tabs (Discover, Watchlist, Opportunities, Applications, Intelligence) and a company profile, like the mobile web layout.
The watchlist, applied marks, notes and profile are saved on the device.

## Run it

Needs a Mac with Xcode 16 or newer (iOS 17 or newer on the device).

1. Open `ios/BorderlessPulse.xcodeproj` in Xcode.
2. Pick an iPhone simulator in the toolbar and press **Run** (⌘R).

On your own iPhone: plug it in, select the **BorderlessPulse** target, open
**Signing & Capabilities**, tick *Automatically manage signing* and choose your Apple ID as the
**Team** (a free Apple ID works for 7 days). If the bundle ID is taken, change
`dev.cyclebyte.borderless.pulse` to something of your own. Then pick the phone and press Run.
On the phone, trust the developer in Settings → General → VPN & Device Management.

## Changing files

The project is generated from the Swift files in `BorderlessPulse/`. After adding, removing or
renaming one, run `python3 ios/scripts/gen-xcodeproj.py`; CI fails if the committed project is
out of date. `node ios/scripts/gen-categories.mjs` regenerates `Categories.swift` from
`web/categories.js`.

`bash ios/scripts/screenshots.sh OUT` builds for the Simulator and screenshots every screen
(CI runs it on each push that touches `ios/` and uploads the screenshots).
