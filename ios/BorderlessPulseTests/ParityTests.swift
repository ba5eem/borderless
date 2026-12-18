import XCTest
@testable import BorderlessPulse

/// The phone and the browser must agree on the Where filter, role categories and regions.
/// Fixtures/parity.json holds the web app's answers (ios/scripts/gen-parity.mjs); the server's
/// test suite checks the web side against the same file (scanner/test/ios-parity.test.js).
final class ParityTests: XCTestCase {
    struct Cases: Decodable {
        struct ReachCase: Decodable { let location: String; let workplace: String?; let limit: String?; let livesIn: String; let regions: [String]; let expect: String }
        struct CategoryCase: Decodable { let title: String; let departments: [String]; let expect: [String] }
        struct RegionCase: Decodable { let country: String; let expect: [String] }
        let reach: [ReachCase]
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
            let p = Make.profile(livesIn: c.livesIn, regions: c.regions)
            let got = Rules.reach(location: c.location, workplace: c.workplace, limit: c.limit, p)
            XCTAssertEqual(got.rawValue, c.expect, "\"\(c.location)\" limit \(c.limit ?? "none") from \(c.livesIn.isEmpty ? "nowhere" : c.livesIn)")
        }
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
