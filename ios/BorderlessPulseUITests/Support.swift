import XCTest

/// What the UI tests share: launching the app on the bundled demo data (DemoData, written by
/// ios/scripts/gen-demo-data.mjs) with nothing saved, finding things by what they say, and
/// keeping screenshots. On demo data the app keeps its watchlist, marks and profile apart from
/// yours (Launch.swift), so running these on your own phone leaves your data alone.
///
/// TOUR_LANDSCAPE=1 in the test environment turns the device to landscape (iPad: the iPhone
/// app is portrait only).
@MainActor
class PulseUITestCase: XCTestCase {
    var app: XCUIApplication!

    override func setUp() async throws {
        app = XCUIApplication()
        if ProcessInfo.processInfo.environment["TOUR_LANDSCAPE"] == "1" {
            XCUIDevice.shared.orientation = .landscapeLeft
        }
    }

    /// Starts the app on the demo data at `screen` (see Launch.swift: discover, pulse, watchlist,
    /// opportunities, applications, intelligence or company:<id>) and waits for the tab bar.
    /// `reset: false` keeps what an earlier launch saved.
    /// A launch that does not reach the tab bar is tried once more (as ios/scripts/screenshots.sh
    /// does), with a screenshot of what was on screen instead.
    @discardableResult
    func launch(_ screen: String? = nil, reset: Bool = true, extra: [String] = []) -> Bool {
        var args = ["-demoData"]
        if reset { args.append("-resetData") }
        if let screen { args += ["-screen", screen] }
        for attempt in 1...2 {
            app.terminate()
            app.launchArguments = args + extra
            app.launch()
            if tab("Discover").waitForExistence(timeout: 30) { return true }
            snap("launch-stuck-\(screen ?? "start")-\(attempt)")
        }
        XCTFail("The app did not finish loading the demo data for \(args + extra), twice: see the launch-stuck screenshots")
        return false
    }

    /// A tab bar button (Discover, Watchlist, Opportunities, Applications, Intelligence).
    func tab(_ name: String) -> XCUIElement { app.buttons[name].firstMatch }

    /// Anything whose label contains `text`.
    func text(_ text: String) -> XCUIElement {
        app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", text)).firstMatch
    }

    /// A button whose label starts with `prefix`, for chips that add a count to their name.
    func button(startingWith prefix: String) -> XCUIElement {
        app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", prefix)).firstMatch
    }

    /// A button whose label contains `text`, for a button whose icon adds to its name.
    func button(containing text: String) -> XCUIElement {
        app.buttons.matching(NSPredicate(format: "label CONTAINS %@", text)).firstMatch
    }

    /// Waits for `marker` and fails the test, naming it, if it does not show.
    @discardableResult
    func shows(_ marker: String, timeout: TimeInterval = 15) -> Bool {
        let found = text(marker).waitForExistence(timeout: timeout)
        XCTAssertTrue(found, "“\(marker)” didn't show")
        return found
    }

    /// Waits until `condition` holds, or fails with `what`.
    func eventually(_ what: String, timeout: TimeInterval = 10, _ condition: () -> Bool) {
        let end = Date().addingTimeInterval(timeout)
        while Date() < end {
            if condition() { return }
            Thread.sleep(forTimeInterval: 0.25)
        }
        XCTFail("Timed out waiting: \(what)")
    }

    /// The number in an element's label ("1,234 companies" → 1234), or -1.
    func number(_ element: XCUIElement) -> Int {
        guard element.exists else { return -1 }
        return Int(element.label.filter(\.isNumber)) ?? -1
    }

    /// Scrolls up until `element` can be tapped (at most `swipes` times).
    func reveal(_ element: XCUIElement, swipes: Int = 8) {
        for _ in 0..<swipes where !(element.exists && element.isHittable) {
            app.swipeUp()
            Thread.sleep(forTimeInterval: 0.4)
        }
    }

    /// Waits for `element`, scrolls to it and taps it.
    func tap(_ element: XCUIElement, _ what: String, timeout: TimeInterval = 10) {
        guard element.waitForExistence(timeout: timeout) else { return XCTFail("No \(what) to tap") }
        reveal(element)
        element.tap()
    }

    /// One screenshot, kept with the test result.
    func snap(_ name: String) {
        Thread.sleep(forTimeInterval: 0.5)
        let shot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        shot.name = name
        shot.lifetime = .keepAlways
        add(shot)
    }

    /// Screenshot the screen, then scroll and screenshot again until it stops moving (at most `pages`).
    func capture(_ name: String, pages: Int = 4) {
        Thread.sleep(forTimeInterval: 0.5)
        var last = Data()
        for page in 1...pages {
            let shot = XCUIScreen.main.screenshot()
            if shot.pngRepresentation == last { break }
            last = shot.pngRepresentation
            let attachment = XCTAttachment(screenshot: shot)
            attachment.name = String(format: "%@-%d", name, page)
            attachment.lifetime = .keepAlways
            add(attachment)
            app.swipeUp()
            Thread.sleep(forTimeInterval: 0.6)
        }
    }
}
