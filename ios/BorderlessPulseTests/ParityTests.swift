import XCTest
@testable import BorderlessPulse

/// The phone and the browser must agree on the Where filter, role categories and regions.
/// Fixtures/parity.json holds the web app's answers (ios/scripts/gen-parity.ts); the server's
/// test suite checks the web side against the same file (scanner/test/ios-parity.test.ts).
final class ParityTests: XCTestCase {
    struct Cases: Decodable {
        struct ReachCase: Decodable { let location: String; let workplace: String?; let limit: String?; let livesIn: String; let regions: [String]; let citizenship: String; let expect: String; let eligible: String }
        struct ShowsCase: Decodable { let citizenship: String; let `where`: WhereFilter; let expect: [String] }
        struct CitizenCase: Decodable { let citizenship: String; let expect: [String] }
        struct SuitedCase: Decodable { let title: String; let languages: [String]; let level: String; let urgency: String; let expect: String?; let passes: Bool }
        struct StartupCase: Decodable { let startup: Company.Startup; let expect: String }
        struct CategoryCase: Decodable { let title: String; let departments: [String]; let expect: [String] }
        struct RegionCase: Decodable { let country: String; let expect: [String] }
        struct WorkplaceCase: Decodable { let location: String?; let workplace: String?; let expect: String?; let remote: Bool }
        struct LabelCase: Decodable { let country: String; let expect: String }
        struct EvidenceCase: Decodable {
            struct Source: Decodable { let status: String; let conf: String?; let updated: String?; let flags: [String]?; let ownerCheck: Company.OwnerCheck? }
            struct Expect: Decodable { let label: String; let short: String; let age: String; let notes: [String] }
            let c: Source; let asOf: String; let detail: CompanyDetail.Facts?; let expect: Expect
        }
        struct HiringCase: Decodable { let open: Int?; let on: Bool; let q: String; let watch: Bool; let expect: Bool }
        struct LimitCase: Decodable {
            let location: String, description: String, place: String?, scope: String?
            init(from d: Decoder) throws { var c = try d.unkeyedContainer(); location = try c.decode(String.self); description = try c.decode(String.self); place = try c.decodeIfPresent(String.self); scope = try c.decodeIfPresent(String.self) }
        }
        struct ClassifyCase: Decodable { let job: Research.Job; let citizenship: String; let livesIn: String; let us: Bool; let expect: String }
        struct OpeningCase: Decodable { let url: String; let company: String; let requisition: String; let expect: [String] }
        struct SearchCase: Decodable { let categories: [String]; let stack: [String]; let expect: [String] }
        struct RunCase: Decodable {
            struct Found: Decodable { let provider: String; let job: Research.Job }
            struct Shown: Decodable, Equatable { let url: String; let mode: String }
            struct Counts: Decodable { let eligible: Int; let unique: Int; let dupes: Int; let unresolved: Int; let stale: Int; let kept: Int }
            let us: Bool; let livesIn: String; let seen: [String]; let found: [Found]; let shown: [Shown]; let fresh: Int; let per: [String: Counts]
        }
        struct ModelCase: Decodable { struct Price: Decodable { let `in`: Double; let out: Double; let write: Double; let read: Double }; let id: String; let price: Price }
        let reach: [ReachCase]
        let shows: [ShowsCase]
        let citizens: [CitizenCase]
        let suited: [SuitedCase]
        let startups: [StartupCase]
        let categories: [CategoryCase]
        let regions: [RegionCase]
        let workplaces: [WorkplaceCase]
        let labels: [LabelCase]
        let evidence: [EvidenceCase]
        let hiring: [HiringCase]
        let limits: [LimitCase]
        let classified: [ClassifyCase]
        let openings: [OpeningCase]
        let searches: [SearchCase]
        let runs: [RunCase]
        let model: ModelCase
    }

    /// In Xcode the fixture is copied into the test bundle: the test host in the Simulator cannot be
    /// counted on to read the Mac's source tree. With Swift on Linux (ios/scripts/test-linux.sh)
    /// there is no bundle copy, so it is read next to this file.
    static func fixtureURL() -> URL {
        Bundle(for: ParityTests.self).url(forResource: "parity", withExtension: "json")
            ?? URL(fileURLWithPath: #filePath).deletingLastPathComponent().appendingPathComponent("Fixtures/parity.json")
    }

    struct Unreadable: Error, CustomStringConvertible { let description: String }

    /// Throws, so a missing or broken fixture fails these tests and not the whole run.
    static func fixtureCases() throws -> Cases {
        let url = fixtureURL()
        do { return try JSONDecoder().decode(Cases.self, from: Data(contentsOf: url)) } catch {
            throw Unreadable(description: "could not read \(url.path) (\(error.localizedDescription)); `node ios/scripts/gen-parity.ts` writes it")
        }
    }

    func testWhereFilterMatchesTheWebApp() throws {
        let cases = try Self.fixtureCases()
        XCTAssertGreaterThanOrEqual(cases.reach.count, 20)
        for c in cases.reach {
            let p = Make.profile(livesIn: c.livesIn, regions: c.regions) { $0.citizenship = c.citizenship }
            let got = Rules.reach(location: c.location, workplace: c.workplace, limit: c.limit, p)
            XCTAssertEqual(got.rawValue, c.expect, "\"\(c.location)\" limit \(c.limit ?? "none") from \(c.livesIn.isEmpty ? "nowhere" : c.livesIn), citizen of \(c.citizenship)")
            let l = Rules.textLabel(location: c.location, workplace: c.workplace)
            XCTAssertEqual(Rules.eligibility(l, p).rawValue, c.eligible, "the badge of \"\(c.location)\" from \(c.livesIn), citizen of \(c.citizenship)")
        }
        for c in cases.shows {
            let p = Make.profile { $0.citizenship = c.citizenship; $0.where = c.where }
            XCTAssertEqual(Set(Reach.allCases.filter { Rules.shows($0, p) }.map(\.rawValue)), Set(c.expect), "\(c.where) citizen of \(c.citizenship)")
        }
    }

    func testCitizenshipLanguagesAndLevelMatchTheWebApp() throws {
        let cases = try Self.fixtureCases()
        for c in cases.citizens { XCTAssertEqual(Seeker.citizenOf(Make.profile { $0.citizenship = c.citizenship }), c.expect, c.citizenship) }
        for c in cases.suited {
            let p = Make.profile { $0.languages = c.languages; $0.level = c.level; $0.urgency = c.urgency; $0.exclude = [] }
            XCTAssertEqual(Seeker.unsuited(c.title, p)?.rawValue, c.expect, "\(c.title) for \(c.level) \(c.urgency) \(c.languages)")
            XCTAssertEqual(Rules.passesCodeFilter(Make.posting(1, c.title), p), c.passes, "\(c.title) for \(c.level) \(c.urgency) \(c.languages)")
        }
        for c in cases.startups { XCTAssertEqual(c.startup.text, c.expect) }
    }

    func testRoleCategoriesMatchTheWebApp() throws {
        for c in try Self.fixtureCases().categories {
            XCTAssertEqual(Categories.of(c.title, departments: c.departments).map { Categories.all[$0].key }, c.expect, c.title)
        }
    }

    func testRegionsMatchTheWebApp() throws {
        for c in try Self.fixtureCases().regions { XCTAssertEqual(Rules.regionsFor(c.country), c.expect, c.country) }
    }

    func testEveryCategoryPatternCompilesOnThisEngine() {
        XCTAssertEqual(Categories.unreadable, [], "these patterns in web/categories.ts do not compile with ICU (#367)")
    }

    func testRemoteRolesMatchTheWebApp() throws {
        for c in try Self.fixtureCases().workplaces {
            XCTAssertEqual(Rules.workplaceOf(location: c.location, workplace: c.workplace)?.rawValue, c.expect, "\(c.location ?? "no location"), \(c.workplace ?? "no flag")")
            XCTAssertEqual(Rules.isRemoteRole(location: c.location, workplace: c.workplace), c.remote, "\(c.location ?? "no location"), \(c.workplace ?? "no flag")")
        }
    }

    func testCountryNamesMatchTheWebApp() throws {
        for c in try Self.fixtureCases().labels { XCTAssertEqual(Seeker.countryLabel(c.country), c.expect) }
    }

    func testEvidenceMatchesTheWebApp() throws {
        for c in try Self.fixtureCases().evidence {
            var extra: [String: Any] = ["status": c.c.status, "flags": c.c.flags ?? []]
            extra["conf"] = c.c.conf; extra["updated"] = c.c.updated
            if let o = c.c.ownerCheck { extra["ownerCheck"] = ["on": o.on as Any, "note": o.note as Any? ?? NSNull()] }
            let ev = Evidence(Make.company("a", extra: extra), asOf: c.asOf, detail: c.detail)
            XCTAssertEqual([ev.label, ev.line, ev.age.rawValue], [c.expect.label, c.expect.short, c.expect.age])
            XCTAssertEqual(ev.notes, c.expect.notes)
        }
        let ev = Evidence(Make.company("a", extra: ["status": "source_verified_worldwide", "conf": "medium", "updated": "2025-06"]), asOf: "2026-12-20",
                          detail: try Make.decode(CompanyDetail.Facts.self, ["checkedOn": "2026-12-01"]))
        XCTAssertEqual(ev.weight, "Jun 2025 · medium confidence")
        XCTAssertEqual(ev.dates, "source updated 2025-06 · looked at 2026-12-01")
    }

    @MainActor func testHiringNowMatchesTheWebApp() async throws {
        for c in try Self.fixtureCases().hiring {
            var f = Filters(); f.hiring = c.on; f.q = c.q; f.watch = c.watch
            XCTAssertEqual(AppStore.hiringShows(Make.company("a", extra: ["open": c.open as Any? ?? NSNull()]), f), c.expect, "\(c)")
        }
    }

    // MARK: research

    func testPlaceLimitsMatchTheWebApp() throws {
        for c in try Self.fixtureCases().limits {
            let l = Facts.remoteLimit(location: c.location, description: c.description)
            XCTAssertEqual([l?.place, l.map { $0.country ? "country" : "region" }], [c.place, c.scope], "\(c.location): \(c.description)")
        }
    }

    func testResearchVerdictsMatchTheWebApp() throws {
        for c in try Self.fixtureCases().classified {
            let p = Make.profile(livesIn: c.livesIn) { $0.citizenship = c.citizenship; $0.where.us = c.us }
            XCTAssertEqual(Research.classify(c.job, p).text, c.expect, "\(c.job) from \(c.livesIn), citizen of \(c.citizenship)")
        }
    }

    func testOpeningKeysAndSearchesMatchTheWebApp() throws {
        let cases = try Self.fixtureCases()
        for c in cases.openings { XCTAssertEqual(Dedupe.keys(url: c.url, company: c.company, requisition: c.requisition), c.expect, c.url) }
        for c in cases.searches { XCTAssertEqual(Research.defaultSearches(Make.profile { $0.categories = c.categories; $0.stack = c.stack }), c.expect) }
    }

    func testWhatARunKeepsAndCountsMatchesTheWebApp() throws {
        for c in try Self.fixtureCases().runs {
            let p = Make.profile(livesIn: c.livesIn)
            let out = Research.combine(c.found.map { .init(provider: $0.provider, name: $0.provider, verdict: Research.classify($0.job, p), job: $0.job) }, us: c.us, seen: Set(c.seen))
            XCTAssertEqual(out.jobs.map { Cases.RunCase.Shown(url: $0.url, mode: $0.mode) }.sorted { $0.url < $1.url }, c.shown)
            XCTAssertEqual(out.fresh, c.fresh)
            for (id, n) in c.per {
                XCTAssertEqual(out.per[id], .init(eligible: n.eligible, unique: n.unique, dupes: n.dupes, unresolved: n.unresolved, stale: n.stale, kept: n.kept), id)
            }
        }
    }

    func testTheModelAndItsPriceAreTheWebApps() throws {
        let m = try Self.fixtureCases().model
        XCTAssertEqual(Research.model, m.id)
        XCTAssertEqual([Research.price.input, Research.price.output, Research.price.write, Research.price.read], [m.price.in, m.price.out, m.price.write, m.price.read])
    }
}
