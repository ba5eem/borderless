import XCTest
@testable import BorderlessPulse

/// Rules.swift: the ports of web/filters.js.
final class RulesTests: XCTestCase {
    func testWholeWordMatchOnly() {
        XCTAssertTrue(Rules.has("remote us only", "us"))
        XCTAssertTrue(Rules.has("us", "us"))
        XCTAssertFalse(Rules.has("australia", "us"))
        XCTAssertFalse(Rules.has("business", "us"))
        XCTAssertTrue(Rules.has("c++ developer", "c++"), "special characters are escaped")
    }

    // MARK: passesCodeFilter

    func testExcludeWordsDropInternships() {
        let p = Profile()
        XCTAssertTrue(Rules.passesCodeFilter(Make.posting(1, "Backend Engineer"), p))
        XCTAssertFalse(Rules.passesCodeFilter(Make.posting(2, "Software Engineering Intern"), p))
        XCTAssertFalse(Rules.passesCodeFilter(Make.posting(3, "Working Student, Data"), p))
        XCTAssertTrue(Rules.passesCodeFilter(Make.posting(4, "Internal Tools Engineer"), p), "a whole word, not a prefix")
    }

    func testIncludeWordsNeedOneMatch() {
        let p = Make.profile { $0.include = ["react", " Node "] }
        XCTAssertTrue(Rules.passesCodeFilter(Make.posting(1, "Senior React Developer"), p))
        XCTAssertTrue(Rules.passesCodeFilter(Make.posting(2, "Node Engineer"), p), "trimmed and lowercased")
        XCTAssertFalse(Rules.passesCodeFilter(Make.posting(3, "Go Engineer"), p))
    }

    func testCategoriesFilterByRoleKind() {
        let p = Make.profile { $0.categories = ["swe"] }
        XCTAssertTrue(Rules.passesCodeFilter(Make.posting(1, "Software Engineer"), p))
        XCTAssertFalse(Rules.passesCodeFilter(Make.posting(2, "Account Executive"), p))
        XCTAssertFalse(Rules.passesCodeFilter(Make.posting(3, "Barista"), p), "no category at all is not a match")
    }

    func testOfficeAndHybridRolesNeverPass() {
        let p = Profile()
        XCTAssertFalse(Rules.passesCodeFilter(Make.posting(1, "Engineer", workplace: "hybrid"), p))
        XCTAssertFalse(Rules.passesCodeFilter(Make.posting(2, "Engineer", workplace: "onsite"), p))
        XCTAssertFalse(Rules.passesCodeFilter(Make.posting(3, "Engineer", location: "Berlin (Hybrid)", workplace: nil), p))
        XCTAssertFalse(Rules.passesCodeFilter(Make.posting(4, "Engineer", location: "London, in-office", workplace: nil), p))
        XCTAssertFalse(Rules.passesCodeFilter(Make.posting(5, "Engineer", location: "On-site, Austin", workplace: nil), p))
        XCTAssertTrue(Rules.passesCodeFilter(Make.posting(6, "Engineer", location: "Austin, TX", workplace: nil), p), "a city alone is not an office role")
    }

    // MARK: textLabel

    func testTextLabelReadsTheLocationLine() {
        XCTAssertEqual(Rules.textLabel(location: "Remote - Worldwide", workplace: nil).scope, .worldwide)
        XCTAssertEqual(Rules.textLabel(location: "Anywhere", workplace: "remote").scope, .worldwide)
        XCTAssertEqual(Rules.textLabel(location: "Remote", workplace: nil).scope, .unclear)
        XCTAssertEqual(Rules.textLabel(location: nil, workplace: nil).scope, .unclear)
        XCTAssertEqual(Rules.textLabel(location: "Remote", workplace: "hybrid").scope, .onsiteOrHybrid)
        XCTAssertEqual(Rules.textLabel(location: "Hybrid - NYC", workplace: nil).scope, .onsiteOrHybrid)
        let l = Rules.textLabel(location: "Remote (Germany or France / Spain)", workplace: nil)
        XCTAssertEqual(l.scope, .regions)
        XCTAssertEqual(l.regions, ["Germany", "France", "Spain"])
        XCTAssertTrue(l.fromText)
    }

    func testAWorldwideLocationWithAnExceptionKeepsTheException() {
        let l = Rules.textLabel(location: "Remote - Anywhere (except United States)", workplace: nil)
        XCTAssertEqual(l.scope, .regions)
        XCTAssertEqual(l.regions, ["Anywhere except United States"])
        let us = Make.profile(livesIn: "United States"), ph = Make.profile(livesIn: "Philippines")
        XCTAssertEqual(Rules.eligibility(l, us), .no)
        XCTAssertEqual(Rules.eligibility(l, ph), .yes)
        XCTAssertEqual(Rules.reach(location: "Anywhere except United States", workplace: nil, limit: nil, us), .elsewhere)
        XCTAssertEqual(Rules.reach(location: "Anywhere except United States", workplace: nil, limit: nil, ph), .worldwide)
        XCTAssertEqual(Rules.textLabel(location: "Worldwide", workplace: nil).scope, .worldwide, "no exception: still worldwide")
    }

    // MARK: eligibility

    func testEligibilityFromALabel() {
        let ph = Make.profile(livesIn: "Philippines")
        let label = { (r: [String]) in WhereLabel(scope: .regions, regions: r, fromText: false) }
        XCTAssertEqual(Rules.eligibility(WhereLabel(scope: .worldwide, regions: [], fromText: false), ph), .yes)
        XCTAssertEqual(Rules.eligibility(WhereLabel(scope: .unclear, regions: [], fromText: false), ph), .maybe)
        XCTAssertEqual(Rules.eligibility(WhereLabel(scope: .onsiteOrHybrid, regions: [], fromText: false), ph), .no)
        XCTAssertEqual(Rules.eligibility(label(["Philippines"]), ph), .yes)
        XCTAssertEqual(Rules.eligibility(label(["Germany"]), ph), .no)
        XCTAssertEqual(Rules.eligibility(label(["Worldwide except Philippines"]), ph), .no)
        XCTAssertEqual(Rules.eligibility(label(["Philippines excluding Manila"]), ph), .yes)
    }

    func testUSOnlyRolesAreMaybeOnlyWithTheUSSwitchOn() {
        let us = WhereLabel(scope: .regions, regions: ["United States"], fromText: false)
        XCTAssertEqual(Rules.eligibility(us, Make.profile(livesIn: "Philippines")), .no)
        XCTAssertEqual(Rules.eligibility(us, Make.profile(livesIn: "Philippines") { $0.where.us = true }), .maybe)
        XCTAssertEqual(Rules.eligibility(us, Make.profile(livesIn: "United States")), .yes)
    }

    // MARK: places

    func testPlacesOfAddsTheCountrysRegionsOnce() {
        let p = Make.profile(livesIn: " Philippines ", regions: ["APAC", "Worldwide", "Remote", ""])
        XCTAssertEqual(Rules.placesOf(p), ["philippines", "apac", "asia", "asia pacific", "southeast asia"])
        XCTAssertEqual(Rules.placesOf(Profile()), [])
    }

    // MARK: shows

    func testWorldwideOnlyHidesLimitedRolesUntilTheirSwitchIsOn() {
        var p = Profile()
        XCTAssertEqual(p.where.mode, "worldwide")
        XCTAssertTrue(Rules.shows(.worldwide, p))
        XCTAssertTrue(Rules.shows(.office, p), "office roles go by the remote-only toggles, not this filter")
        for k in [Reach.us, .home, .unstated, .elsewhere] { XCTAssertFalse(Rules.shows(k, p), k.rawValue) }
        p.where.us = true
        XCTAssertTrue(Rules.shows(.us, p))
        p.where.home = true
        XCTAssertTrue(Rules.shows(.home, p))
        p.where.unstated = true
        XCTAssertTrue(Rules.shows(.unstated, p))
        XCTAssertFalse(Rules.shows(.elsewhere, p), "no switch brings in other countries")
        p.where.mode = "anywhere"
        for k in Reach.allCases { XCTAssertTrue(Rules.shows(k, p), k.rawValue) }
    }

    func testCountryLimitedRolesAreHiddenByDefault() {
        // The roles from the New jobs report: limited to one country, nowhere set as home.
        let p = Profile()
        for (loc, limit) in [("Dublin, Ireland", "Ireland"), ("Bangalore, India", "India"), ("Remote (USA)", "United States")] {
            let k = Rules.reach(location: loc, workplace: nil, limit: limit, p)
            XCTAssertFalse(Rules.shows(k, p), "\(loc) is \(k.rawValue)")
        }
    }

    func testALimitInTheTextBeatsAWorldwideLocation() {
        XCTAssertEqual(Rules.reach(location: "Worldwide", workplace: "remote", limit: nil, Profile()), .worldwide)
        XCTAssertEqual(Rules.reach(location: "Worldwide", workplace: "remote", limit: "France", Profile()), .elsewhere)
        XCTAssertEqual(Rules.reach(location: "Worldwide", workplace: "remote", limit: "France", Make.profile(livesIn: "France")), .home)
    }

    func testAnExclusionOfWhereYouLiveIsElsewhere() {
        XCTAssertEqual(Rules.reach(location: "Remote", workplace: nil, limit: "Worldwide except Philippines", Make.profile(livesIn: "Philippines")), .elsewhere)
        XCTAssertEqual(Rules.reach(location: "Remote", workplace: nil, limit: "Worldwide except Philippines", Make.profile(livesIn: "Germany")), .worldwide)
    }

    // MARK: evidence

    func testEvidenceScore() {
        XCTAssertEqual(Rules.evidenceScore(Make.company("a", extra: ["status": "source_verified_worldwide", "conf": "medium"])), 70)
        XCTAssertEqual(Rules.evidenceScore(Make.company("b", extra: ["status": "source_verified_worldwide"])), 50)
        XCTAssertEqual(Rules.evidenceScore(Make.company("c", extra: ["status": "requires_verification"])), 20)
        XCTAssertEqual(Rules.evidenceScore(Make.company("d", extra: ["status": "likely_region_restricted"])), 10)
    }
}
