import XCTest
@testable import BorderlessPulse

/// The phone and the browser must agree on the Where filter, role categories and regions.
/// Fixtures/parity.json holds the web app's answers (ios/scripts/gen-parity.mjs); the server's
/// test suite checks the web side against the same file (scanner/test/ios-parity.test.js).
final class ParityTests: XCTestCase {
    struct Cases: Decodable {
        struct ReachCase: Decodable { let location: String; let workplace: String?; let limit: String?; let livesIn: String; let regions: [String]; let citizenship: String; let expect: String; let eligible: String }
        struct ShowsCase: Decodable { let citizenship: String; let `where`: WhereFilter; let expect: [String] }
        struct CitizenCase: Decodable { let citizenship: String; let expect: [String] }
        struct SuitedCase: Decodable { let title: String; let languages: [String]; let level: String; let urgency: String; let expect: String?; let passes: Bool }
        struct StartupCase: Decodable { let startup: Company.Startup; let expect: String }
        struct CategoryCase: Decodable { let title: String; let departments: [String]; let expect: [String] }
        struct RegionCase: Decodable { let country: String; let expect: [String] }
        let reach: [ReachCase]
        let shows: [ShowsCase]
        let citizens: [CitizenCase]
        let suited: [SuitedCase]
        let startups: [StartupCase]
        let categories: [CategoryCase]
        let regions: [RegionCase]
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
            throw Unreadable(description: "could not read \(url.path) (\(error.localizedDescription)); `node ios/scripts/gen-parity.mjs` writes it")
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
}
