import XCTest
@testable import BorderlessPulse
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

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
        XCTAssertEqual(Research.classify(job(["expired": true]), p), .drop(.expired))
        XCTAssertEqual(Research.classify(job(["paid": false]), p), .drop(.unpaid))
        XCTAssertEqual(Research.classify(job(["workplace": "hybrid"]), p), .drop(.hybrid))
        XCTAssertEqual(Research.classify(job(["workplace": "onsite"]), p), .drop(.onsite))
    }

    func testClassifyByCountries() {
        let ph = Make.profile(livesIn: "Philippines")
        XCTAssertEqual(Research.classify(job(["countries": ["USA", "United States"]]), ph), .mode(.us))
        XCTAssertEqual(Research.classify(job(["countries": ["Philippines", "Vietnam"]]), ph), .mode(.worldwide))
        XCTAssertEqual(Research.classify(job(["countries": ["Germany"]]), ph), .drop(.elsewhere))
        XCTAssertEqual(Research.classify(job(["countries": ["Germany"]]), Profile()), .mode(.unverified), "no country set: nothing ruled out")
        XCTAssertEqual(Research.classify(job(["countries": ["Worldwide", " "], "worldwide": true]), ph), .mode(.worldwide), "broad words are not countries")
        XCTAssertEqual(Research.classify(job(), ph), .mode(.unverified))
    }

    func testDefaultSearches() {
        XCTAssertEqual(Research.defaultSearches(Profile()), ["remote worldwide"])
        XCTAssertEqual(Research.defaultSearches(Make.profile { $0.stack = ["swift", "go", "rust"] }), ["remote swift go developer"])
        XCTAssertEqual(Research.defaultSearches(Make.profile { $0.categories = ["swe", "data", "pm", "qa"]; $0.stack = ["swift"] }),
                       ["remote software engineering", "remote data", "remote product management"])
    }

    func testAToolListedTwiceIsAskedForOnce() {
        XCTAssertEqual(Research.toolConfigs(["search", "get", "search"]), ["search": ["enabled": true], "get": ["enabled": true]])
    }

    // MARK: a run, and what the server is told about it (#353)

    private static func ticket(_ id: String, auth: String? = nil) -> [String: Any] {
        ["runId": "r-\(id)", "id": id, "name": id.uppercased(), "url": "https://\(id).test/mcp", "tools": ["search"], "authKind": auth as Any? ?? NSNull(), "searchTerms": ["remote"]]
    }
    private static func found(_ url: String, _ edit: [String: Any] = [:]) -> [String: Any] {
        ["title": "Engineer", "company": "Acme", "company_website": "https://acme.test", "url": url, "requisition_id": "", "location": "Remote", "posted": "2026-12-17", "workplace": "remote",
         "worldwide": true, "countries": [], "paid": true, "expired": false, "description": ""].merging(edit) { $1 }
    }
    private static func claude(_ jobs: [[String: Any]]) -> [String: Any] {
        let text = String(decoding: try! JSONSerialization.data(withJSONObject: ["jobs": jobs]), as: UTF8.self)
        return ["model": "claude-haiku-5-5", "stop_reason": "end_turn", "usage": ["input_tokens": 1_000_000, "output_tokens": 0], "content": [["type": "text", "text": text]]]
    }
    /// A signed-in admin with a key, and a server that hands out these tickets; `ask` is Anthropic.
    @MainActor private func admin(_ tickets: [[String: Any]], _ ask: @escaping @Sendable (Int) throws -> (Int, Any)) async -> (FakeServer, Account, Research, UserDefaults) {
        let asked = Counter(), list = Box(tickets)
        let server = FakeServer { path, _ in
            switch path {
            case "/api/auth/me": return (200, AccountTests.me)
            case "/api/research/providers": return (200, AccountTests.providers)
            case "/api/research/runs": return (200, ["tickets": list.value, "skipped": []])
            case "/v1/messages": return try ask(asked.next())
            default: return (200, ["ok": true])
            }
        }
        let keys = FakeKeys(); keys.items["claude-api-key"] = "sk-secret"
        let a = Account(keys: keys, send: server.send)
        await a.refresh()
        let name = "research-tests", defaults = UserDefaults(suiteName: name)!
        defaults.removePersistentDomain(forName: name)
        return (server, a, Research(send: server.send, defaults: defaults), defaults)
    }
    private final class Counter: @unchecked Sendable { private let lock = NSLock(); private var n = 0; func next() -> Int { lock.withLock { n += 1; return n } } }
    private final class Box: @unchecked Sendable { let value: [[String: Any]]; init(_ v: [[String: Any]]) { value = v } }

    @MainActor func testARunSaysWhatEachProviderAdded() async {
        let (server, a, r, _) = await admin([Self.ticket("a"), Self.ticket("b")]) { n in
            (200, Self.claude(n == 1 ? [Self.found("https://acme.test/1"), Self.found("https://beta.test/1", ["company": "Beta", "workplace": "hybrid"])]
                : [Self.found("https://acme.test/1?utm_source=b"), Self.found("https://gamma.test/1", ["company": "Gamma"])]))
        }
        await r.run(account: a, profile: Profile())
        XCTAssertEqual(r.errors, [])
        XCTAssertEqual(r.results.map(\.company), ["Acme", "Gamma"], "one opening from two providers is listed once")
        XCTAssertEqual(r.results.first?.provider, "A, B")
        let finished = server.sent("/api/research/runs/r-a/finish")[0]
        XCTAssertEqual([finished["results"] as? Int, finished["ineligible"] as? Int], [2, 1])
        XCTAssertEqual(finished["usd"] as? Double ?? 0, 0.1, accuracy: 0.0001)
        let runs = server.sent("/api/research/runs/evaluate")[0]["runs"] as? [[String: Any]] ?? []
        XCTAssertEqual(runs.map { $0["runId"] as? String }, ["r-a", "r-b"])
        XCTAssertEqual(runs.map { $0["unique"] as? Int }, [0, 1])
        XCTAssertEqual(runs.map { $0["dupes"] as? Int }, [1, 1])
        XCTAssertEqual(runs.map { $0["kept"] as? Int }, [1, 2])
        XCTAssertTrue(r.note.contains("2 new to you"), r.note)
        // The same roles again are not new.
        await r.run(account: a, profile: Profile())
        XCTAssertEqual(r.results.count, 2)
        XCTAssertTrue(r.note.contains("0 new to you"), r.note)
    }

    @MainActor func testNoConnectionFreesTheSlotAndTheOtherTickets() async {
        let (server, a, r, _) = await admin([Self.ticket("a"), Self.ticket("b"), Self.ticket("c")]) { _ in throw URLError(.cannotConnectToHost) }
        await r.run(account: a, profile: Profile())
        XCTAssertEqual(server.sent("/api/research/runs/r-a/finish").first?["notSent"] as? Bool, true)
        XCTAssertEqual(server.sent.filter { $0.path.hasSuffix("/release") }.map(\.path), ["/api/research/runs/r-b/release", "/api/research/runs/r-c/release"])
        XCTAssertEqual(server.sent("/v1/messages").count, 1, "no other provider is tried without a connection")
    }

    @MainActor func testATimeoutMayHaveBeenBilledSoTheAttemptCounts() async {
        let (server, a, r, _) = await admin([Self.ticket("a")]) { _ in throw URLError(.timedOut) }
        await r.run(account: a, profile: Profile())
        XCTAssertNil(server.sent("/api/research/runs/r-a/finish").first?["notSent"])
        XCTAssertEqual(server.sent("/api/research/runs/r-a/finish").first?["ok"] as? Bool, false)
    }

    @MainActor func testABadKeyStopsTheRunAndIsNotRepeatedInTheError() async {
        let (server, a, r, _) = await admin([Self.ticket("a"), Self.ticket("b")]) { _ in (401, ["error": ["type": "authentication_error", "message": "invalid key sk-secret"]]) }
        await r.run(account: a, profile: Profile())
        XCTAssertEqual(server.sent("/v1/messages").count, 1)
        XCTAssertEqual(r.errors, ["A: invalid key [key]"])
        XCTAssertEqual(server.sent("/api/research/runs/r-a/finish").first?["error"] as? String, "invalid key [key]")
        XCTAssertEqual(server.sent("/api/research/runs/r-b/release").count, 1)
    }

    @MainActor func testOneProvidersTroubleDoesNotStopTheNext() async {
        let (server, a, r, _) = await admin([Self.ticket("t", auth: "bearer"), Self.ticket("a"), Self.ticket("b")]) { n in
            n == 1 ? (500, ["error": ["message": "overloaded"]]) : (200, Self.claude([Self.found("https://acme.test/1")]))
        }
        await r.run(account: a, profile: Profile())
        XCTAssertEqual(server.sent("/api/research/runs/r-t/release").first?["reason"] as? String, "no token")
        XCTAssertEqual(r.results.map(\.url), ["https://acme.test/1"])
        XCTAssertEqual((server.sent("/api/research/runs/evaluate").first?["runs"] as? [Any])?.count, 1, "only runs that answered are evaluated")
    }

    @MainActor func testACancelledRunStillGivesItsTicketsBack() async {
        let (server, a, r, _) = await admin([Self.ticket("a"), Self.ticket("b")]) { _ in throw URLError(.cancelled) }
        let t = Task { await r.run(account: a, profile: Profile()) }
        t.cancel()
        await t.value
        let back = server.sent.filter { $0.path.hasSuffix("/release") || $0.path.hasSuffix("/finish") }
        XCTAssertEqual(Set(back.map { $0.path.split(separator: "/")[3] }), ["r-a", "r-b"])
        XCTAssertFalse(back.contains(where: \.cancelled), "sent from a task that is not cancelled, or URLSession would drop it")
        XCTAssertFalse(r.running)
    }

    @MainActor func testWhatTheServerRefusesIsShown() async {
        let server = FakeServer { path, _ in path == "/api/auth/me" ? (200, AccountTests.me) : path == "/api/research/runs" ? (429, ["error": "daily limit reached"]) : (200, AccountTests.providers) }
        let keys = FakeKeys(); keys.items["claude-api-key"] = "sk-1"
        let a = Account(keys: keys, send: server.send), r = Research(send: server.send)
        await a.refresh()
        await r.run(account: a, profile: Profile())
        XCTAssertEqual(r.note, "daily limit reached")
    }

    func testPlacesAreMatchedByWholeWords() {
        XCTAssertEqual(Research.limitFits("Australia", Make.profile { $0.citizenship = "US" }), .no, "us is not in australia")
        XCTAssertEqual(Research.limitFits("Indiana", Make.profile(livesIn: "India")), .no)
        XCTAssertEqual(Research.limitFits("Canada, India", Make.profile(livesIn: "India")), .yes)
    }
}
