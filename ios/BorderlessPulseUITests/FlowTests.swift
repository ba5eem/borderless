import XCTest

/// What a person does in the app, on the demo data: watch a company, search and filter the
/// employers, change the Where filter, save, prep, apply and hide roles, and find it all again
/// after the app is closed. Each test starts with nothing saved.
final class FlowTests: PulseUITestCase {

    override func setUp() async throws {
        try await super.setUp()
        continueAfterFailure = false
    }

    /// Watch a company from its profile, find it on the Watchlist, and stop watching it there.
    func testWatchAndUnwatchACompany() {
        launch("company:supabase")
        XCTAssertTrue(shows("WORLDWIDE HIRING EVIDENCE"))
        tap(app.buttons["Watch"], "Watch button")
        XCTAssertTrue(app.buttons["Stop watching"].waitForExistence(timeout: 5), "The profile does not say Watching")
        snap("watch-profile")

        tab("Watchlist").tap()
        // Nothing is watched until you say so, so Kestrel DB is alone.
        XCTAssertTrue(app.staticTexts["1 company"].waitForExistence(timeout: 10))
        let stop = app.buttons["Stop watching Kestrel DB"]
        XCTAssertTrue(stop.exists, "Kestrel DB is not on the Watchlist")
        snap("watch-list")
        tap(stop, "Stop watching Kestrel DB")
        XCTAssertTrue(app.staticTexts["0 companies"].waitForExistence(timeout: 5))
        XCTAssertFalse(app.buttons["Stop watching Kestrel DB"].exists)
    }

    /// Search the employers, narrow them with a filter, and clear it.
    func testSearchAndFilterTheEmployers() {
        launch("discover")
        let count = app.staticTexts["company-count"]
        XCTAssertTrue(count.waitForExistence(timeout: 15))
        let all = number(count)
        XCTAssertGreaterThan(all, 10)

        let search = app.textFields.firstMatch
        tap(search, "search field")
        search.typeText("kest")
        eventually("the search finds Kestrel DB alone") { number(count) == 1 }
        XCTAssertTrue(button(startingWith: "Kestrel DB,").exists, "Kestrel DB is not listed")
        snap("search")
        tap(app.buttons["Clear search"], "Clear search")
        eventually("the list is back") { number(count) == all }

        tap(button(containing: "Filters"), "Filters button")
        let hiring = app.buttons["Hiring now"].firstMatch
        XCTAssertTrue(hiring.waitForExistence(timeout: 5) && hiring.isSelected, "Hiring now is not on from the start")
        tap(hiring, "Hiring now")
        // Careers-page and untracked employers have no open count, so they come in.
        eventually("without Hiring now there are more") { number(count) > all }
        XCTAssertTrue(shows("also with nothing open"))
        snap("filter-hiring")
        tap(app.buttons["Clear"].firstMatch, "Clear")
        eventually("Clear brings the list back") { number(count) == all }

        // Two of the demo companies are startups.
        tap(app.buttons["Startups"], "Startups")
        eventually("Startups lists the two") { number(count) == 2 }
        snap("filter-startups")
        tap(app.buttons["Startups"], "Startups")
        eventually("and off again") { number(count) == all }
    }

    /// Worldwide only is the default; Anywhere and the + chips add roles, and back again.
    func testWhereFilter() {
        launch("opportunities")
        let count = app.staticTexts["match-count"]
        XCTAssertTrue(count.waitForExistence(timeout: 15))
        let worldwide = number(count)
        XCTAssertGreaterThan(worldwide, 0, "No worldwide roles in the demo data")
        XCTAssertTrue(button(startingWith: "Worldwide only").isSelected)
        XCTAssertTrue(button(startingWith: "+ US-only").exists)
        snap("where-worldwide")

        tap(app.buttons["Anywhere"], "Anywhere")
        eventually("Anywhere lists at least as many roles") { number(count) >= worldwide }
        XCTAssertFalse(button(startingWith: "+ US-only").exists, "The + chips stay on Anywhere")
        snap("where-anywhere")
        let anywhere = number(count)

        tap(app.buttons["Worldwide only"], "Worldwide only")
        eventually("Worldwide only is back to where it started") { number(count) == worldwide }

        tap(button(startingWith: "+ US-only"), "+ US-only")
        eventually("+ US-only adds roles, up to Anywhere") { number(count) >= worldwide && number(count) <= anywhere }
        XCTAssertTrue(button(startingWith: "+ US-only").isSelected)
        tap(button(startingWith: "+ US-only"), "+ US-only")
        eventually("+ US-only off again") { number(count) == worldwide }
    }

    /// Mark a role applied, save one, prep one and hide one, and find them in Applications.
    func testSaveApplyPrepAndHide() {
        launch("opportunities")
        let count = app.staticTexts["match-count"]
        XCTAssertTrue(count.waitForExistence(timeout: 15))
        let start = number(count)
        XCTAssertGreaterThanOrEqual(start, 3, "Too few roles in the demo data for this test")

        // The first role: applied, then out of the list with Hide applied.
        tap(app.buttons["Mark applied"].firstMatch, "Mark applied")
        XCTAssertTrue(app.buttons["Applied. Tap to undo"].waitForExistence(timeout: 5))
        snap("role-applied")
        tap(app.buttons["Hide applied"], "Hide applied")
        eventually("Hide applied takes it out") { number(count) == start - 1 }

        // The next: saved, then hidden (it stays saved).
        tap(app.buttons["Save to Applications"].firstMatch, "Save")
        XCTAssertTrue(app.buttons["Saved. Tap to unsave"].waitForExistence(timeout: 5))
        tap(app.buttons["Hide"].firstMatch, "Hide")
        eventually("Hide takes it out") { number(count) == start - 2 }

        // The next: a prep timer.
        tap(app.buttons["Start a prep timer for this role"].firstMatch, "Prep")
        XCTAssertTrue(app.buttons["Stop the prep timer"].waitForExistence(timeout: 5))
        snap("role-prepping")

        // Show hidden brings the hidden one back.
        tap(app.buttons["Show hidden"], "Show hidden")
        eventually("Show hidden brings it back") { number(count) == start - 1 }

        tab("Applications").tap()
        XCTAssertTrue(app.staticTexts["1 applied"].waitForExistence(timeout: 10))
        XCTAssertTrue(shows("SAVED · 1"))
        XCTAssertTrue(shows("PREPARING · 1"))
        XCTAssertTrue(shows("APPLIED · 1"))
        capture("applications-filled", pages: 3)

        // Undo the application from here.
        app.swipeDown(); app.swipeDown()
        tap(app.buttons["Applied. Tap to undo"].firstMatch, "Applied")
        XCTAssertTrue(app.staticTexts["0 applied"].waitForExistence(timeout: 5))
        XCTAssertTrue(shows("APPLIED · 0"))
    }

    /// Where you work from changes the + chip, and that and your marks are still there after the app is closed.
    func testProfileAndMarksSurviveARelaunch() {
        launch("opportunities")
        XCTAssertTrue(app.staticTexts["match-count"].waitForExistence(timeout: 15))
        tap(app.buttons["Save to Applications"].firstMatch, "Save")
        XCTAssertTrue(app.buttons["Saved. Tap to unsave"].waitForExistence(timeout: 5))

        tap(app.buttons["Profile and title filters"], "settings button")
        let country = app.textFields.matching(NSPredicate(format: "placeholderValue == %@", "Country")).firstMatch
        tap(country, "You work from field")
        country.typeText("Philippines")
        XCTAssertTrue(button(startingWith: "+ Philippines-only").waitForExistence(timeout: 5), "The + chip does not name the country")
        snap("settings-country")
        tap(app.buttons["Close"].firstMatch, "Close")
        XCTAssertTrue(button(startingWith: "+ Philippines-only").waitForExistence(timeout: 5))

        // Closed and opened again, without -resetData.
        launch("applications", reset: false)
        XCTAssertTrue(shows("SAVED · 1"), "The saved role is gone after a relaunch")
        tab("Opportunities").tap()
        XCTAssertTrue(button(startingWith: "+ Philippines-only").waitForExistence(timeout: 10), "Where you work from is gone after a relaunch")
        tap(app.buttons["Profile and title filters"], "settings button")
        XCTAssertEqual(country.waitForExistence(timeout: 5) ? country.value as? String : nil, "Philippines")
    }

    /// A role's company name opens the company's profile, and Read opens the posting.
    func testFromARoleToItsCompanyAndPosting() {
        launch("opportunities")
        XCTAssertTrue(app.staticTexts["match-count"].waitForExistence(timeout: 15))
        tap(app.buttons["Read"].firstMatch, "Read")
        XCTAssertTrue(shows("POSTING"))
        XCTAssertTrue(shows("Where this role can be done from has not been checked"))
        snap("posting")
        tap(app.buttons["Company profile"], "Company profile")
        XCTAssertTrue(shows("WORLDWIDE HIRING EVIDENCE"))
        XCTAssertTrue(shows("AVAILABLE JOBS"))
        snap("posting-company")
        app.navigationBars.buttons.element(boundBy: 0).tap()   // Back
        XCTAssertTrue(app.staticTexts["match-count"].waitForExistence(timeout: 10))
    }
}
