# Borderless Pulse for iPhone and iPad

> **On pause since January 1, 2027.** Work goes into the desktop version first ([CLAUDE.md](../CLAUDE.md)). The website on a phone is still looked after.

A SwiftUI app over the same public API as the web app (`https://borderless.cyclebyte.dev`).
Five of the web app's six areas as tabs, all but Career (Discover, Watchlist, Opportunities, Applications, Intelligence) and a company profile, like the mobile web layout.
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

## Tests

Unit tests are in `ios/BorderlessPulseTests` (XCTest). They cover the Where filter and the other rules, the evidence wording, the API models, what is saved on the phone (also from older builds, and data that cannot be read), the store's filters, marks, lists and loading, the account and key, and research runs.
In Xcode, press ⌘U. From the command line on a Mac, run `bash ios/scripts/test.sh`.
`ParityTests` checks the app against `Fixtures/parity.json`, which holds the web app's answers for the same Where filter, category, region, evidence and research cases. The scanner suite holds the web app to a copy of its own, so while the app is on pause the web app can change without it (see Starting again).
Every pull request runs the tests that need no Apple framework with Swift on Linux (`bash ios/scripts/test-linux.sh`). The iOS app workflow runs the full suite in the Simulator.

UI tests are in `ios/BorderlessPulseUITests` (XCUITest). They launch the app and use it as a person would:
- `ReleaseTour` opens every screen and keeps scrolling screenshots of each, and shoots the main screens at the largest text sizes.
- `FlowTests` watches and unwatches a company, searches and filters the employers, changes the Where filter, saves, preps, applies and hides roles, and checks the profile and marks are still there after the app is closed.
- `LiveDataTests` loads the live API, as you use the app.

Apart from `LiveDataTests`, they run on `DemoData`, a small fixed slice of the live API bundled with the app (`node ios/scripts/gen-demo-data.ts` rewrites it), so every run sees the same companies, offline. The app reads it when launched with `-demoData`, and then keeps its watchlist, marks and profile apart from yours, so the tests leave your own data on the phone alone. `-resetData` (only with `-demoData`) starts from nothing saved.

From the command line on a Mac: `bash ios/scripts/ui-tests.sh` (Simulator; the screenshots land in `build/ui-tests/screens`).
On your iPhone: in Xcode, set the signing Team (see Run it) on all three targets, BorderlessPulse, BorderlessPulseTests and BorderlessPulseUITests, pick the phone and press ⌘U (or run one class from the Test navigator, ⌘6). Keep the phone unlocked while they run. The screenshots are on each test in the Report navigator (⌘9).

## Starting again after the pause

The web app's rules may have moved on. On any computer with Node:

1. `node ios/scripts/gen-parity.ts --ios` brings `Fixtures/parity.json` up to date, and says if the place words in `Rules.swift` are behind.
2. `node ios/scripts/gen-categories.ts` does the same for `Categories.swift`.
3. Run the tests. Each case of `ParityTests` that fails is a rule to bring over.

Then take the pause out of [CLAUDE.md](../CLAUDE.md) and the top of this page.

## Changing files

The project is generated from the Swift files in `BorderlessPulse/`, `BorderlessPulseTests/` and `BorderlessPulseUITests/`.
After adding, removing or renaming one, run `python3 ios/scripts/gen-xcodeproj.py`; CI fails if the committed project is
out of date. `node ios/scripts/gen-categories.ts` regenerates `Categories.swift` from
`web/categories.ts`.

`bash ios/scripts/screenshots.sh OUT` builds for the Simulator and screenshots every screen
(CI runs it on each push that touches `ios/` and uploads the screenshots).
