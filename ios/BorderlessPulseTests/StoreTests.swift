import XCTest
@testable import BorderlessPulse

/// Store.swift: filters, saved marks and the derived lists, without the network.
final class StoreTests: XCTestCase {
    private var saved: [String: Data] = [:]

    // AppStore keeps `mine` and `marks` in UserDefaults: set aside whatever is there and put it back.
    override func setUp() {
        super.setUp()
        for k in ["mine", "marks"] {
            if let d = UserDefaults.standard.data(forKey: k) { saved[k] = d }
            UserDefaults.standard.removeObject(forKey: k)
        }
    }
    override func tearDown() {
        for k in ["mine", "marks"] {
            if let d = saved[k] { UserDefaults.standard.set(d, forKey: k) } else { UserDefaults.standard.removeObject(forKey: k) }
        }
        saved = [:]
        super.tearDown()
    }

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
}
