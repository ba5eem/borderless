import XCTest

/// Release check: opens every screen on the demo data and keeps a screenshot of each
/// (scrolling to show long screens in full), runs Xcode's accessibility audit on each, and
/// shoots the main screens at the largest text sizes, so a person can review them on each
/// device. The screenshots are attachments on the test result (Xcode: Report navigator).
final class ReleaseTour: PulseUITestCase {

    override func setUp() async throws {
        try await super.setUp()
        continueAfterFailure = true
    }

    func testTourEveryScreen() {
        let screens: [(name: String, screen: String, marker: String)] = [
            ("01-discover-employers", "discover", "MATRIX"),
            ("02-discover-overview", "pulse", "OPPORTUNITY RADAR"),
            ("03-watchlist", "watchlist", "DAILY DIGEST"),
            ("04-opportunities", "opportunities", "matching roles"),
            ("05-applications-empty", "applications", "Press Save on a role"),
            ("06-intelligence", "intelligence", "HIRING TREND"),
            // A board with worldwide roles, a region-restricted one, a careers page only, and nothing tracked.
            ("07-company-gitlab", "company:gitlab", "WORLDWIDE HIRING EVIDENCE"),
            ("08-company-stripe", "company:stripe", "WORLDWIDE HIRING EVIDENCE"),
            ("09-company-automattic", "company:automattic", "WORLDWIDE HIRING EVIDENCE"),
            ("10-company-abstractops", "company:abstractops", "WORLDWIDE HIRING EVIDENCE"),
        ]
        for s in screens where launch(s.screen) && shows(s.marker) {
            capture(s.name)
        }

        // The company filters, opened.
        if launch("discover") && shows("MATRIX") {
            tap(button(containing: "Filters"), "Filters button")
            if shows("Hiring now") { capture("11-discover-filters", pages: 1) }
        }

        // Profile and settings, from Opportunities.
        if launch("opportunities") && shows("matching roles") {
            tap(app.buttons["Profile and title filters"], "settings button")
            if shows("YOU WORK FROM") { capture("12-settings", pages: 3) }
        }

        // A posting, opened with Read.
        if launch("opportunities") && shows("matching roles") {
            tap(app.buttons["Read"].firstMatch, "Read button")
            if shows("POSTING") { capture("13-posting", pages: 2) }
        }
    }

    /// Xcode's accessibility audit on every screen: a button or image with no description, or the
    /// wrong traits, fails the test; contrast, clipped text and small targets go into an attached
    /// report to review, since some are judgement calls (a deliberately quiet caption).
    func testAccessibilityAudit() throws {
        var report: [String] = []
        func audit(_ screen: String) throws {
            Thread.sleep(forTimeInterval: 0.5)
            try app.performAccessibilityAudit { issue in
                report.append("\(screen): \(issue.compactDescription). \(issue.element?.label ?? "-") (\(issue.element?.identifier ?? ""))")
                // Text on the page is read as written: "not human-readable" there is not a missing label.
                if issue.element?.elementType == .staticText { return true }
                switch issue.auditType {
                case .sufficientElementDescription, .trait: return false
                default: return true
                }
            }
        }
        let screens: [(String, String, String)] = [
            ("discover", "discover", "MATRIX"), ("overview", "pulse", "OPPORTUNITY RADAR"), ("watchlist", "watchlist", "DAILY DIGEST"),
            ("opportunities", "opportunities", "matching roles"), ("applications", "applications", "Press Save on a role"),
            ("intelligence", "intelligence", "HIRING TREND"), ("company", "company:gitlab", "WORLDWIDE HIRING EVIDENCE"),
        ]
        for (name, screen, marker) in screens where launch(screen) && shows(marker) {
            try audit(name)
        }
        if launch("opportunities") && shows("matching roles") {
            tap(app.buttons["Profile and title filters"], "settings button")
            if shows("YOU WORK FROM") { try audit("settings") }
        }
        let attachment = XCTAttachment(string: report.isEmpty ? "No issues." : report.joined(separator: "\n"))
        attachment.name = "accessibility-audit"
        attachment.lifetime = .keepAlways
        add(attachment)
    }

    /// The largest text sizes, to check nothing is cut off.
    func testLargestTextSizes() {
        for size in ["AccessibilityXL", "AccessibilityXXXL"] {
            let category = ["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategory\(size)"]
            for (name, screen, marker) in [("discover", "discover", "MATRIX"), ("opportunities", "opportunities", "matching roles"),
                                           ("watchlist", "watchlist", "DAILY DIGEST"), ("company", "company:gitlab", "WORLDWIDE HIRING EVIDENCE")]
            where launch(screen, extra: category) && shows(marker) {
                capture("type-\(size)-\(name)", pages: 2)
            }
        }
    }
}

/// The live API, as you use the app: no demo data, and your own watchlist and profile, only read.
final class LiveDataTests: PulseUITestCase {
    func testLoadsTheLiveData() {
        app.launchArguments = ["-screen", "discover"]
        app.launch()
        let count = app.staticTexts["company-count"]
        let failed = app.staticTexts["Could not load hiring data."]
        eventually("the live data loads", timeout: 90) { count.exists || failed.exists }
        snap("live-discover")
        XCTAssertFalse(failed.exists, "The API did not load: the reason is on the live-discover screenshot")
        XCTAssertGreaterThan(number(count), 100, "Far fewer companies than the live list has")
        tab("Opportunities").tap()
        XCTAssertTrue(app.staticTexts["match-count"].waitForExistence(timeout: 30))
        snap("live-opportunities")
    }
}
