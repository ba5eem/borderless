# App Store screenshots

Ready to upload to App Store Connect, in this order:

- `iphone-6.9-*.jpg`: 1320 × 2868, the iPhone 6.9" display. App Store Connect scales them down for smaller iPhones.
- `ipad-13-*.jpg`: 2064 × 2752, the iPad 13" display. These are required because the app runs on iPad.

JPEG has no alpha channel, so App Store Connect accepts them.

## Making them again

1. Run the iOS app workflow from Actions → iOS app → Run workflow. Tick "Only the App Store screens" to skip the tests.
2. Download its `appstore-raw` artifact, which holds the raw Simulator screens on demo data.
3. Run `node ios/scripts/appstore.mjs path/to/appstore-raw ios/AppStore`.

The script sets the captions and the order in `SHOTS`. It needs Playwright, as installed by `npm ci` in `scanner/`.
