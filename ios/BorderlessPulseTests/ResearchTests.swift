import XCTest
@testable import BorderlessPulse

/// Research.swift: how roles found through MCP research are cleaned up and sorted.
final class ResearchTests: XCTestCase {
    private func job(_ edit: [String: Any] = [:]) -> Research.Job {
        var j: [String: Any] = ["title": "Engineer", "company": "Acme", "company_website": "https://acme.test", "url": "https://acme.test/jobs/1",
                                "location": "Remote", "posted": "2026-12-17", "workplace": "remote", "worldwide": false, "countries": [],
                                "paid": true, "expired": false, "description": ""]
        for (k, v) in edit { j[k] = v }
        return try! Make.decode(Research.Job.self, j)
    }

    func testCanonicalURLDropsTrackingAndFragments() {
        XCTAssertEqual(Research.canonicalUrl("https://Jobs.Example.com/a/?utm_source=x&id=4&gh_src=y#apply"), "https://jobs.example.com/a/?id=4")
        XCTAssertEqual(Research.canonicalUrl("https://jobs.example.com/a/?ref=feed"), "https://jobs.example.com/a")
        XCTAssertEqual(Research.canonicalUrl("http://x.test/b?fbclid=1&gclid=2&lever-source=3"), "http://x.test/b")
        XCTAssertNil(Research.canonicalUrl("mailto:jobs@example.com"))
        XCTAssertNil(Research.canonicalUrl("not a url"))
    }

    func testClassifyDropsWhatCannotBeApplied() {
        let p = Profile()
        XCTAssertNil(Research.classify(job(["expired": true]), p))
        XCTAssertNil(Research.classify(job(["paid": false]), p))
        XCTAssertNil(Research.classify(job(["workplace": "hybrid"]), p))
        XCTAssertNil(Research.classify(job(["workplace": "onsite"]), p))
    }

    func testClassifyByCountries() {
        let ph = Make.profile(livesIn: "Philippines")
        XCTAssertEqual(Research.classify(job(["countries": ["USA", "United States"]]), ph), "us")
        XCTAssertEqual(Research.classify(job(["countries": ["Philippines", "Vietnam"]]), ph), "worldwide")
        XCTAssertNil(Research.classify(job(["countries": ["Germany"]]), ph))
        XCTAssertEqual(Research.classify(job(["countries": ["Germany"]]), Profile()), "unverified", "no country set: nothing ruled out")
        XCTAssertEqual(Research.classify(job(["countries": ["Worldwide", " "], "worldwide": true]), ph), "worldwide", "broad words are not countries")
        XCTAssertEqual(Research.classify(job(), ph), "unverified")
    }

    func testDefaultSearches() {
        XCTAssertEqual(Research.defaultSearches(Profile()), ["remote worldwide"])
        XCTAssertEqual(Research.defaultSearches(Make.profile { $0.stack = ["swift", "go", "rust"] }), ["remote swift go developer"])
        XCTAssertEqual(Research.defaultSearches(Make.profile { $0.categories = ["swe", "data_eng", "pm", "qa"]; $0.stack = ["swift"] }),
                       ["remote swe", "remote data eng", "remote pm"])
    }

    func testAToolListedTwiceIsAskedForOnce() {
        XCTAssertEqual(Research.toolConfigs(["search", "get", "search"]), ["search": ["enabled": true], "get": ["enabled": true]])
    }
}
