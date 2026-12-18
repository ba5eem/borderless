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

    /// Read from the source tree: the Simulator runs on the Mac and sees its files.
    static let cases: Cases = {
        let url = URL(fileURLWithPath: #filePath).deletingLastPathComponent().appendingPathComponent("Fixtures/parity.json")
        return try! JSONDecoder().decode(Cases.self, from: Data(contentsOf: url))
    }()

    func testWhereFilterMatchesTheWebApp() {
        XCTAssertGreaterThanOrEqual(Self.cases.reach.count, 20)
        for c in Self.cases.reach {
            let p = Make.profile(livesIn: c.livesIn, regions: c.regions)
            let got = Rules.reach(location: c.location, workplace: c.workplace, limit: c.limit, p)
            XCTAssertEqual(got.rawValue, c.expect, "\"\(c.location)\" limit \(c.limit ?? "none") from \(c.livesIn.isEmpty ? "nowhere" : c.livesIn)")
        }
    }

    func testRoleCategoriesMatchTheWebApp() {
        for c in Self.cases.categories {
            XCTAssertEqual(Categories.of(c.title, departments: c.departments).map { Categories.all[$0].key }, c.expect, c.title)
        }
    }

    func testRegionsMatchTheWebApp() {
        for c in Self.cases.regions { XCTAssertEqual(Rules.regionsFor(c.country), c.expect, c.country) }
    }
}
