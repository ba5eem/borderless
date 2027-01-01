import XCTest
@testable import BorderlessPulse

/// Store.swift: filters, saved marks and the derived lists, without the network.
final class StoreTests: XCTestCase {
    private var saved: [String: Any] = [:]
    private static let keys = ["mine", "marks", "unreadable"]

    // AppStore keeps `mine`, `marks` and what it could not read in UserDefaults: set aside whatever is there and put it back.
    override func setUp() {
        super.setUp()
        for k in Self.keys {
            if let d = UserDefaults.standard.object(forKey: k) { saved[k] = d }
            UserDefaults.standard.removeObject(forKey: k)
        }
    }
    override func tearDown() {
        Saved.dropKept(.standard)   // only what this test kept: an earlier list was set aside
        for k in Self.keys {
            if let d = saved[k] { UserDefaults.standard.set(d, forKey: k) } else { UserDefaults.standard.removeObject(forKey: k) }
        }
        saved = [:]
        super.tearDown()
    }
    private func put(_ key: String, _ json: Any) throws { UserDefaults.standard.set(try JSONSerialization.data(withJSONObject: json), forKey: key) }

    // MARK: Filters, Marks, Tab

    func testFilterCounts() {
        var f = Filters()
        XCTAssertEqual(f.activeCount, 0)
        f.q = "acme"; f.status = "source_verified_worldwide"
        XCTAssertEqual(f.activeCount, 2)
        XCTAssertEqual(f.panelCount, 0, "search and status are not in the Filters panel")
        f.size = "51-250"; f.watch = true; f.sort = "name"
        XCTAssertEqual(f.activeCount, 4, "sorting is not a filter")
        XCTAssertEqual(f.panelCount, 2)
    }

    func testMarksFromAnOlderSaveGetDefaults() throws {
        let m = try Make.decode(Marks.self, ["applied": [1, 2]])
        XCTAssertEqual(m.applied, [1, 2])
        XCTAssertEqual(m.saved, [])
        XCTAssertEqual(m.reported, [:])
    }

    func testPrepSecondsCountsARunningTimer() {
        var m = Marks()
        let now = Date(timeIntervalSince1970: 1_000_000)
        XCTAssertEqual(m.prepSeconds(1, now: now), 0)
        m.prep[1] = .init(seconds: 90, since: nil)
        XCTAssertEqual(m.prepSeconds(1, now: now), 90)
        m.prep[1] = .init(seconds: 90, since: now.addingTimeInterval(-30))
        XCTAssertEqual(m.prepSeconds(1, now: now), 120, accuracy: 0.001)
    }

    func testTabsFromLaunchArguments() {
        XCTAssertEqual(Tab(legacy: "pulse"), .discover)
        XCTAssertEqual(Tab(legacy: "matrix"), .discover)
        XCTAssertEqual(Tab(legacy: "matches"), .opportunities)
        XCTAssertEqual(Tab(legacy: "applications"), .applications)
        XCTAssertNil(Tab(legacy: "nope"))
        XCTAssertEqual(Tab.allCases, [.discover, .watchlist, .opportunities, .applications, .intelligence])
    }

    // MARK: AppStore
    // `async` lets Swift on Linux, whose test list knows no actors, run them on the main actor.

    @MainActor private func store() -> AppStore {
        let s = AppStore()
        s.companies = [
            Make.company("acme", name: "Acme", extra: ["open": 10, "new30": 1, "status": "source_verified_worldwide", "tech": ["swift", "go"], "remote": "fully_remote", "size": "51-250", "cats": ["swe": 3]]),
            Make.company("beta", name: "Beta", extra: ["open": 30, "new30": 5, "aliases": ["B Corp"], "atsWarning": true, "size": "1-10"]),
            Make.company("gamma", name: "Gamma", extra: ["open": 0, "remote": "hybrid", "size": "unknown"]),
        ]
        return s
    }

    @MainActor func testFilteredSortsByOpenRolesThenName() async {
        let s = store()
        s.filters.hiring = false
        XCTAssertEqual(s.filtered.map(\.id), ["beta", "acme", "gamma"])
        s.filters.sort = "name"
        XCTAssertEqual(s.filtered.map(\.id), ["acme", "beta", "gamma"])
        s.filters.sort = "new"
        XCTAssertEqual(s.filtered.map(\.id), ["beta", "acme", "gamma"])
        s.filters.sort = "size"
        XCTAssertEqual(s.filtered.map(\.id), ["acme", "beta", "gamma"], "unknown size last")
    }

    @MainActor func testFilteredAppliesEveryFilter() async {
        let s = store()
        s.filters.q = "b corp"
        XCTAssertEqual(s.filtered.map(\.id), ["beta"], "aliases are searched")
        s.filters = Filters(); s.filters.hiring = true
        XCTAssertEqual(Set(s.filtered.map(\.id)), ["acme", "beta"])
        s.filters = Filters(); s.filters.warn = true
        XCTAssertEqual(s.filtered.map(\.id), ["beta"])
        s.filters = Filters(); s.filters.remote = "remote"
        XCTAssertEqual(s.filtered.map(\.id), ["acme"])
        s.filters = Filters(); s.filters.remote = "unknown"
        XCTAssertEqual(s.filtered.map(\.id), ["beta"])
        s.filters = Filters(); s.filters.tech = "go"
        XCTAssertEqual(s.filtered.map(\.id), ["acme"])
        s.filters = Filters(); s.filters.cat = "swe"
        XCTAssertEqual(s.filtered.map(\.id), ["acme"])
        s.filters = Filters(); s.filters.status = "source_verified_worldwide"
        XCTAssertEqual(s.filtered.map(\.id), ["acme"])
    }

    @MainActor func testStartupsCanBeFiltered() async {
        let s = store()
        s.companies.append(Make.company("delta", extra: ["open": 1, "startup": ["founded": 2021, "team": NSNull(), "stage": "Seed", "detail": NSNull(), "source": NSNull(), "on": "2026-12-27"]]))
        XCTAssertNil(s.companies[0].startup)
        s.filters.startup = true
        XCTAssertEqual(s.filtered.map(\.id), ["delta"])
        XCTAssertEqual(s.filtered.first?.startup?.text, "Startup · founded 2021 · Seed")
        XCTAssertEqual(s.filters.panelCount, 1)
    }

    @MainActor func testANewProfileFieldRebuildsTheRoleIndex() async {
        let key = RoleIndex.Key(Profile())
        let edits: [(inout Profile) -> Void] = [{ $0.citizenship = "US" }, { $0.languages = ["english"] }, { $0.level = "mid" }, { $0.urgency = "any" }]
        for (i, edit) in edits.enumerated() { XCTAssertNotEqual(key, RoleIndex.Key(Make.profile(edit)), "edit \(i)") }
    }

    @MainActor func testTheWholeProfileIsSavedAndAnOlderOneStillOpens() async throws {
        let p = Make.profile(livesIn: "Philippines") { $0.citizenship = "US, Ireland"; $0.languages = ["english"]; $0.level = "senior"; $0.urgency = "any" }
        XCTAssertEqual(try JSONDecoder().decode(Profile.self, from: JSONEncoder().encode(p)), p)
        let old = try Make.decode(Profile.self, ["livesIn": "Kenya", "stack": ["swift"]])
        XCTAssertEqual([old.livesIn, old.citizenship, old.level, old.urgency], ["Kenya", "", "", ""])
        XCTAssertEqual(old.languages, [])
    }

    @MainActor func testWatchingRedrawsTheWatchlistFilter() async {
        let s = store()
        s.mine.watch = []
        s.filters.watch = true
        XCTAssertEqual(s.filtered.map(\.id), [])
        s.toggleWatch("gamma")
        XCTAssertEqual(s.filtered.map(\.id), ["gamma"])
        s.toggleWatch("gamma")
        XCTAssertEqual(s.filtered.map(\.id), [])
    }

    @MainActor func testFitFromYourStack() async {
        let s = store()
        let acme = s.companies[0]
        XCTAssertNil(s.fit(acme), "no stack set")
        s.mine.profile.stack = ["swift"]
        XCTAssertEqual(s.overlap(acme), ["swift"])
        XCTAssertEqual(s.fit(acme), 70)
        s.mine.profile.stack = ["swift", "go"]
        XCTAssertEqual(s.fit(acme), 95)
        XCTAssertNil(s.fit(s.companies[1]), "no tech known")
    }

    @MainActor func testCandidatesAreRolesAtTheCompaniesShownThatPassTheTitleFilters() async {
        let s = store()
        s.postings = [
            Make.posting(1, "Backend Engineer", companies: ["acme"]),
            Make.posting(2, "Software Engineering Intern", companies: ["acme"]),
            Make.posting(3, "Frontend Engineer", companies: ["beta"]),
            Make.posting(4, "Engineer", workplace: "hybrid", companies: ["acme"]),
        ]
        XCTAssertEqual(s.candidates([s.companies[0]]).map(\.id), [1])
        XCTAssertEqual(Set(s.candidates(s.companies).map(\.id)), [1, 3])
        s.mine.profile.include = ["frontend"]
        XCTAssertEqual(s.candidates(s.companies).map(\.id), [3], "a profile change starts over")
    }

    @MainActor func testWhereFilterHidesCountryLimitedRolesAndCountsThem() async {
        let s = store()
        s.mine.profile = Profile()
        let roles: [(id: Int, location: String?, workplace: String?, limit: String?)] = [
            (1, "Worldwide", "remote", nil), (2, "Dublin, Ireland", nil, "Ireland"), (3, "Remote (USA)", "remote", "United States"),
            (4, "Remote US", "remote", "United States"), (5, "Remote", "remote", nil),
        ]
        XCTAssertEqual(roles.filter { s.whereShows($0.id, location: $0.location, workplace: $0.workplace, limit: $0.limit) }.map(\.id), [1])
        XCTAssertEqual(s.whereHidden(roles), [.elsewhere: 1, .us: 2, .unstated: 1])
        s.mine.profile.where.us = true
        XCTAssertEqual(roles.filter { s.whereShows($0.id, location: $0.location, workplace: $0.workplace, limit: $0.limit) }.map(\.id), [1, 3, 4])
        s.mine.profile.where.mode = "anywhere"
        XCTAssertEqual(s.whereHidden(roles), [:])
    }

    @MainActor func testBadgesSeparateWhereYouLiveFromTheUSSwitch() async {
        let s = store()
        s.mine.profile = Make.profile(livesIn: "Philippines") { $0.where.us = true }
        let b = s.badges(9, location: "Remote - United States", workplace: "remote")
        XCTAssertEqual(b.label.scope, .regions)
        XCTAssertEqual(b.ww, .no)
        XCTAssertEqual(b.here, .no)
        XCTAssertEqual(b.you, .maybe)
    }

    @MainActor func testMarksAndReports() async {
        let s = store()
        s.toggle(\.applied, 5)
        XCTAssertTrue(s.marks.applied.contains(5))
        s.toggle(\.applied, 5)
        XCTAssertFalse(s.marks.applied.contains(5))
        s.report(6, "not remote")
        XCTAssertEqual(s.marks.reported[6], "not remote")
        XCTAssertTrue(s.marks.hidden.contains(6), "a report hides the role")
        s.togglePrep(7)
        XCTAssertNotNil(s.marks.prep[7]?.since)
        s.togglePrep(7)
        XCTAssertNil(s.marks.prep[7]?.since)
        XCTAssertGreaterThanOrEqual(s.marks.prep[7]?.seconds ?? -1, 0)
    }

    @MainActor func testMarksAndProfileAreSavedOnThePhone() async throws {
        let s = store()
        s.toggle(\.saved, 11)
        s.mine.profile.livesIn = "Kenya"
        let again = AppStore()
        XCTAssertNil(again.savedNotice)
        XCTAssertTrue(again.marks.saved.contains(11))
        XCTAssertEqual(again.mine.profile.livesIn, "Kenya")
    }

    @MainActor func testTheUntouchedSampleProfileIsReset() async throws {
        let sample: [String: Any] = ["watch": [], "applied": [], "hidden": [], "notes": [:],
                                     "profile": ["livesIn": "Philippines", "stack": ["javascript", "nodejs", "react", "typescript", "sql"], "categories": ["swe"], "usAuthorized": true]]
        UserDefaults.standard.set(try JSONSerialization.data(withJSONObject: sample), forKey: "mine")
        XCTAssertEqual(AppStore().mine.profile, Profile())

        var edited = sample
        edited["profile"] = ["livesIn": "Philippines", "stack": ["javascript"], "categories": ["swe"], "usAuthorized": true]
        UserDefaults.standard.set(try JSONSerialization.data(withJSONObject: edited), forKey: "mine")
        XCTAssertEqual(AppStore().mine.profile.livesIn, "Philippines", "an edited profile is kept")
    }

    @MainActor func testAppliedAndHiddenMoveOverFromBeforeMarks() async throws {
        let old: [String: Any] = ["watch": [], "applied": [3], "hidden": [4], "notes": [:], "profile": [:]]
        UserDefaults.standard.set(try JSONSerialization.data(withJSONObject: old), forKey: "mine")
        let s = AppStore()
        XCTAssertEqual(s.marks.applied, [3])
        XCTAssertEqual(s.marks.hidden, [4])
    }

    @MainActor func testNavigation() async {
        let s = store()
        s.go(.watchlist)
        s.open("acme")
        XCTAssertEqual(s.paths[.watchlist], ["acme"])
        s.discover(charts: true)
        XCTAssertEqual(s.tab, .discover)
        XCTAssertTrue(s.discoverCharts)
    }

    // MARK: loading in the background (#234, #235, #236)

    @MainActor func testTheRoleIndexSaysWhatTheStoreWorksOutOneByOne() async {
        let s = store()
        s.postings = [
            Make.posting(1, "Backend Engineer", location: "Worldwide", companies: ["acme"]),
            Make.posting(2, "Software Engineering Intern", companies: ["acme"]),
            Make.posting(3, "Frontend Engineer", location: "Remote (USA)", limit: "United States", companies: ["beta"]),
            Make.posting(4, "Engineer", workplace: "hybrid", companies: ["acme"]),
            Make.posting(5, "Designer", location: "Remote - Europe", companies: ["beta"]),
        ]
        s.mine.profile = Make.profile(livesIn: "Germany") { $0.where.us = true }
        let index = RoleIndex.build(s.postings, s.mine.profile)
        XCTAssertEqual(index.pass, Set(s.candidates(s.companies).map(\.id)))
        for p in s.postings {
            XCTAssertEqual(index.reach[p.id], s.reach(p.id, location: p.location, workplace: p.workplace, limit: p.limit), p.title)
            let b = s.badges(p.id, location: p.location, workplace: p.workplace)
            XCTAssertEqual(index.badges[p.id]?.label, b.label, p.title)
            XCTAssertEqual([index.badges[p.id]?.ww, index.badges[p.id]?.here, index.badges[p.id]?.you], [b.ww, b.here, b.you], p.title)
        }
    }

    @MainActor func testMatchesListsWhatTheTogglesAsk() async {
        let s = store()
        s.postings = [
            Make.posting(1, "Backend Engineer", location: "Worldwide", companies: ["beta"]),
            Make.posting(2, "Frontend Engineer", location: "Worldwide", companies: ["acme"]),
            Make.posting(3, "Designer", location: "Remote (USA)", limit: "United States", companies: ["acme"]),
        ]
        var o = AppStore.MatchOptions()
        XCTAssertEqual(s.matches(o).rows.map(\.id), [2, 1], "newest first")
        XCTAssertEqual(s.matches(o).hidden, [.us: 1])
        XCTAssertEqual([s.matches(o).candidates, s.matches(o).shown], [3, 2])
        o.sort = "company"
        XCTAssertEqual(s.matches(o).rows.map(\.id), [2, 1], "Acme before Beta")
        s.toggle(\.applied, 2)
        XCTAssertEqual(s.matches(o).rows.count, 2)
        o.hideApplied = true
        XCTAssertEqual(s.matches(o).rows.map(\.id), [1])
        s.toggle(\.hidden, 1)
        XCTAssertEqual(s.matches(o).rows.map(\.id), [])
        o.showHidden = true
        XCTAssertEqual(s.matches(o).rows.map(\.id), [1])
        s.mine.profile.where.us = true
        XCTAssertEqual(Set(s.matches(o).rows.map(\.id)), [1, 3])
        s.filters.q = "beta"
        XCTAssertEqual(s.matches(o).rows.map(\.id), [1], "the company filters apply")
    }

    @MainActor func testRolesAreFoundByCompanyAndId() async {
        let s = store()
        XCTAssertEqual(s.openRoles(at: "acme").count, 0)
        s.postings = [Make.posting(1, "A", companies: ["acme", "beta"]), Make.posting(2, "B", companies: ["beta"])]
        XCTAssertEqual(s.openRoles(at: "beta").map(\.id), [1, 2])
        XCTAssertEqual(s.posting(1)?.title, "A")
        XCTAssertNil(s.posting(9))
        s.postings = []
        XCTAssertNil(s.posting(1), "new data replaces the old")
    }

    // MARK: hiring now, from the start (#384)

    @MainActor func testEmployersWithNothingOpenAreLeftOutAndCounted() async {
        let s = store()
        XCTAssertEqual(s.filters.activeCount, 0, "it is the default, not a filter you set")
        XCTAssertEqual(s.filtered.map(\.id), ["beta", "acme"])
        XCTAssertEqual(s.pool.map(\.id), ["acme", "beta"])
        XCTAssertEqual(s.notHiring, 1)
        s.filters.size = "1-10"
        XCTAssertEqual(s.notHiring, 0, "only those the other filters let through")
        s.filters = Filters(); s.filters.q = "gamma"
        XCTAssertEqual(s.filtered.map(\.id), ["gamma"], "a name you look for always shows")
        s.filters = Filters(); s.filters.hiring = false
        XCTAssertEqual(s.filtered.count, 3)
        XCTAssertEqual(s.notHiring, 0)
        XCTAssertEqual([s.filters.activeCount, s.filters.panelCount], [1, 1])
    }

    @MainActor func testEmployersThatTakeUSCitizensAbroad() async {
        let s = store()
        s.companies.append(Make.company("delta", extra: ["open": 1, "us": ["abroad": true]]))
        s.companies.append(Make.company("eps", extra: ["open": 1, "us": ["abroad": false]]))
        s.filters.abroad = true
        XCTAssertEqual(s.filtered.map(\.id), ["delta"])
        XCTAssertEqual(s.filters.panelCount, 1)
    }

    // MARK: saved data that cannot be read (#384)

    @MainActor func testNothingIsWatchedForYou() async { XCTAssertEqual(AppStore().mine.watch, []) }

    @MainActor func testSavedDataFromAnOlderBuildOpensWithoutALoss() async throws {
        try put("mine", ["profile": ["livesIn": "Kenya"]])
        try put("marks", ["saved": [4]])
        let s = AppStore()
        XCTAssertNil(s.savedNotice)
        XCTAssertEqual(s.mine.profile.livesIn, "Kenya")
        XCTAssertEqual(s.mine.watch, [])
        XCTAssertEqual(s.marks.saved, [4])
        XCTAssertEqual(Saved.kept(.standard), [])
    }

    @MainActor func testOnePartThatCannotBeReadDoesNotTakeTheRest() async throws {
        try put("mine", ["watch": "acme", "notes": ["acme": "ask Ana"], "profile": ["livesIn": "Kenya", "where": ["us": "yes", "home": true]]])
        let s = AppStore()
        XCTAssertEqual(s.mine.notes, ["acme": "ask Ana"])
        XCTAssertEqual(s.mine.profile.livesIn, "Kenya")
        XCTAssertTrue(s.mine.profile.where.home)
        XCTAssertNotNil(s.savedNotice)
        s.toggleWatch("beta")
        XCTAssertEqual(Saved.kept(.standard).count, 1)
        XCTAssertTrue(Saved.kept(.standard)[0].contains("\"watch\":\"acme\""), "the bytes as they were, after the app saved again")
    }

    @MainActor func testUnreadableDataIsKeptAndNeverOverwritten() async throws {
        UserDefaults.standard.set(Data("{broken".utf8), forKey: "marks")
        let s = AppStore()
        XCTAssertNotNil(s.savedNotice)
        XCTAssertEqual(s.marks.saved, [])
        s.toggle(\.saved, 8)
        let again = AppStore()
        XCTAssertNil(again.savedNotice, "told once")
        XCTAssertEqual(again.marks.saved, [8])
        UserDefaults.standard.set(Data("{worse".utf8), forKey: "marks")
        _ = AppStore()
        let kept = Saved.kept(.standard).joined()
        XCTAssertTrue(kept.contains("{broken") && kept.contains("{worse"), "a second loss does not replace the first")
    }

    // MARK: company details (#354, #384)

    /// Answers the API's paths from a dictionary; one that is missing fails, as offline.
    private final class Server: @unchecked Sendable {
        private let lock = NSLock()
        private var answers: [String: Any] = [:], log: [String] = []
        subscript(_ path: String) -> Any? {
            get { lock.withLock { answers[path] } }
            set { lock.withLock { answers[path] = newValue } }
        }
        var asked: [String] { lock.withLock { log } }
        func read(_ path: String) throws -> Data {
            guard let a = lock.withLock({ log.append(path); return answers[path] }) else { throw URLError(.notConnectedToInternet) }
            return try JSONSerialization.data(withJSONObject: a)
        }
    }
    private static func job(_ id: Int, _ title: String = "Engineer", _ extra: [String: Any] = [:]) -> [String: Any] {
        ["id": id, "title": title, "url": "https://jobs.test/\(id)"].merging(extra) { $1 }
    }

    @MainActor func testACompanyThatCouldNotBeLoadedSaysSoAndCanBeTriedAgain() async {
        let server = Server(), s = AppStore { try server.read($0) }
        let c = Make.company("acme")
        XCTAssertTrue(s.detailState([c]).loading)
        await s.detail("acme")
        XCTAssertEqual(s.detailFailed, ["acme"])
        XCTAssertFalse(s.detailState([c]).loading)
        XCTAssertEqual(s.detailState([c]).failed, ["acme"])
        server["/api/companies/acme"] = ["open": [Self.job(1)], "closed": []]
        await s.detail("acme")
        XCTAssertEqual(s.detailFailed, [])
        XCTAssertEqual(s.details["acme"]?.open.map(\.id), [1])
        await s.detail("acme")
        XCTAssertEqual(server.asked.count, 2, "once loaded it is not asked for again")
    }

    private static let pulse: [String: Any] = ["asOf": "2026-12-18", "months": [], "days": [], "depts": [], "companies": [
        ["id": "acme", "name": "Acme", "aliases": [], "size": "unknown", "status": "requires_verification", "tech": [], "flags": [], "atsWarning": false, "tracked": "board", "open": 1]]]

    @MainActor func testDetailsFromBeforeTheLastLoadAreReadAgain() async {
        let server = Server(), s = AppStore { try server.read($0) }
        server["/api/pulse"] = Self.pulse
        server["/api/companies/acme"] = ["open": [Self.job(1)], "closed": []]
        await s.detail("acme")
        await s.load()
        XCTAssertNil(s.loadError)
        XCTAssertNotNil(s.details["acme"], "what is on screen stays")
        server["/api/companies/acme"] = nil
        await s.detail("acme")
        XCTAssertEqual(s.details["acme"]?.open.map(\.id), [1], "older facts are better than none")
        XCTAssertEqual(s.detailFailed, [])
        server["/api/companies/acme"] = ["open": [Self.job(2)], "closed": []]
        await s.detail("acme")
        XCTAssertEqual(s.details["acme"]?.open.map(\.id), [2])
    }

    @MainActor func testOnlyTheDetailsUsedLastAreKept() async {
        let server = Server(), s = AppStore { try server.read($0) }
        let ids = (0..<(AppStore.detailLimit + 5)).map { "c\($0)" }
        for id in ids { server["/api/companies/\(id)"] = ["open": [], "closed": []] }
        for id in ids.dropLast(5) { await s.detail(id) }
        await s.detail("c0")
        for id in ids.suffix(5) { await s.detail(id) }
        XCTAssertEqual(s.details.count, AppStore.detailLimit)
        XCTAssertNotNil(s.details["c0"], "looked at again, so it stays")
        XCTAssertNil(s.details["c1"])
        let many = AppStore { try server.read($0) }
        await many.details(ids)
        XCTAssertEqual(many.details.count, ids.count, "a long watchlist shows in full")
    }

    @MainActor func testTwoCompaniesOnOneBoardShareAPostingAndEachChangeHasItsOwnId() async {
        let server = Server(), s = AppStore { try server.read($0) }
        for id in ["acme", "beta"] { server["/api/companies/\(id)"] = ["open": [Self.job(1, "Engineer", ["state": "new", "firstSeen": "2026-12-02"])], "closed": [Self.job(1, "Engineer", ["closedOn": "2026-12-03"])]] }
        await s.details(["acme", "beta"])
        let feed = s.changes([Make.company("acme"), Make.company("beta")])
        XCTAssertEqual(feed.count, 4)
        XCTAssertEqual(Set(feed.map(\.id)).count, 4)
        XCTAssertEqual(feed.map(\.up), [false, false, true, true], "newest first")
    }

    // MARK: Applications (#374)

    @MainActor func testARoleThatClosesKeepsItsNameAndCanBeRemoved() async {
        let s = store()
        for c in s.companies { s.byId[c.id] = c }
        s.postings = [Make.posting(1, "Backend Engineer", companies: ["acme"]), Make.posting(2, "Designer", companies: ["beta"])]
        s.rolesReady = true
        s.toggle(\.saved, 1, url: "https://jobs.test/1")
        s.togglePrep(2)
        XCTAssertEqual(s.applications.saved, [.init(id: 1, title: "Backend Engineer", company: "Acme", url: "https://jobs.test/1", state: .open, prepping: false)])
        s.postings = []
        XCTAssertEqual(s.applications.saved, [.init(id: 1, title: "Backend Engineer", company: "Acme", url: "https://jobs.test/1", state: .closed, prepping: false)])
        XCTAssertEqual(s.applications.preparing, [.init(id: 2, title: "Designer", company: "Beta", url: nil, state: .closed, prepping: true)])
        XCTAssertEqual(AppStore().marks.roles[1]?.title, "Backend Engineer", "kept on the phone")
        s.togglePrep(2)
        XCTAssertFalse(s.applications.preparing[0].prepping, "its timer can be stopped")
        s.forget(1); s.forget(2)
        XCTAssertTrue(s.applications.saved.isEmpty && s.applications.preparing.isEmpty)
        XCTAssertEqual(s.marks.roles, [:])
    }

    @MainActor func testMarksFromBeforeNamesGetThemWhileTheRoleIsOpen() async throws {
        try put("marks", ["applied": [1, 9], "hidden": [3]])
        let server = Server(), s = AppStore { try server.read($0) }
        XCTAssertEqual(s.applications.applied.map(\.state), [.loading, .loading])
        server["/api/pulse"] = Self.pulse
        server["/api/open"] = ["boards": ["1": ["acme"]], "rows": [[1, 1, "Engineer", "Remote", "remote", "2026-12-17", "h", NSNull()], [3, 1, "Hidden one", "Remote", "remote", "2026-12-17", "h", NSNull()]]] as [String: Any]
        await s.load()
        XCTAssertNil(s.rolesError)
        XCTAssertEqual(s.applications.applied.map(\.title), ["A role that is no longer open", "Engineer"])
        XCTAssertEqual(s.applications.applied.map(\.state), [.closed, .open])
        XCTAssertEqual(s.marks.roles, [1: .init(title: "Engineer", company: "Acme")], "only roles in Applications are named")
        XCTAssertFalse(server.asked.contains { $0.hasPrefix("/api/postings/") }, "which roles you marked is not told to the server")
    }

    @MainActor func testUndoingAMarkDropsTheName() async {
        let s = store()
        s.postings = [Make.posting(1, "Engineer", companies: ["acme"])]
        s.toggle(\.applied, 1); s.toggle(\.saved, 1)
        s.toggle(\.applied, 1)
        XCTAssertNotNil(s.marks.roles[1])
        s.toggle(\.saved, 1)
        XCTAssertEqual(s.marks.roles, [:])
    }
}
