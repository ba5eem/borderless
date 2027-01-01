import XCTest
@testable import BorderlessPulse

/// Models.swift and the saved profile: what the API sends and what is kept on the phone.
final class ModelsTests: XCTestCase {
    func testPostingRowWithALimit() throws {
        let p = try Make.decode(Posting.self, [7, 3, "Engineer", "Dublin, Ireland", NSNull(), "2026-12-17", "abc", "Ireland"])
        XCTAssertEqual(p.id, 7)
        XCTAssertEqual(p.board, 3)
        XCTAssertEqual(p.location, "Dublin, Ireland")
        XCTAssertNil(p.workplace)
        XCTAssertEqual(p.limit, "Ireland")
        XCTAssertEqual(p.companies, [])
    }

    func testPostingRowFromAServerBeforeLimits() throws {
        let p = try Make.decode(Posting.self, [7, 3, "Engineer", NSNull(), "remote", "2026-12-17", "abc"])
        XCTAssertNil(p.location)
        XCTAssertNil(p.limit)
        let q = try Make.decode(Posting.self, [8, 3, "Engineer", "Remote", "remote", "2026-12-17"])
        XCTAssertNil(q.limit, "no hash either")
    }

    func testPostingsAreEqualByID() {
        XCTAssertEqual(Make.posting(1, "A"), Make.posting(1, "B"))
        XCTAssertEqual(Set([Make.posting(1, "A"), Make.posting(1, "B"), Make.posting(2, "A")]).count, 2)
    }

    func testOpenListDecodes() throws {
        let o = try Make.decode(OpenList.self, ["boards": ["3": ["acme"]], "rows": [[1, 3, "Engineer", "Remote", "remote", "2026-12-17", "h", NSNull()]]])
        XCTAssertEqual(o.boards["3"], ["acme"])
        XCTAssertEqual(o.rows.map(\.id), [1])
    }

    func testJobLimitComesFromItsFacts() throws {
        let j = try Make.decode(Job.self, ["id": 1, "title": "Engineer", "facts": ["limit": ["where": "Canada", "scope": "country"]]])
        XCTAssertEqual(j.limit, "Canada")
        XCTAssertNil(try Make.decode(Job.self, ["id": 2, "title": "Engineer"]).limit)
        XCTAssertNil(try Make.decode(Job.self, ["id": 3, "title": "Engineer", "facts": ["limit": NSNull()]]).limit)
    }

    func testCompanyDerivedFields() {
        let c = Make.company("acme", extra: ["size": "51-250", "months": [[1, 2], [0, 0], [3, 0], [4, 1]]])
        XCTAssertEqual(c.monthTotals, [3, 0, 3, 5])
        XCTAssertEqual(c.recent3, 8)
        XCTAssertEqual(c.sizeIdx, 2)
        let bare = Make.company("bare", extra: ["size": "huge"])
        XCTAssertEqual(bare.recent3, -1, "no months: sorts last")
        XCTAssertEqual(bare.sizeIdx, 7, "an unknown band counts as unknown")
        XCTAssertEqual(Make.company("acme", name: "Other"), c, "companies are equal by id")
    }

    func testPulseDecodes() throws {
        let p = try Make.decode(Pulse.self, ["asOf": "2026-12-18", "trackingSince": NSNull(), "lastScan": ["day": "2026-12-18", "finishedAt": NSNull()],
                                             "months": ["2026-12"], "days": ["2026-12-18"], "depts": [["key": "eng", "label": "Engineering"]], "companies": []])
        XCTAssertEqual(p.asOf, "2026-12-18")
        XCTAssertEqual(p.depts.first?.label, "Engineering")
        XCTAssertNil(p.lastScan?.finishedAt)
    }

    func testABoardNotReadYetDoesNotHideTheCompany() throws {
        let d = try Make.decode(CompanyDetail.self, ["open": [], "closed": [], "boards": [
            ["platform": "lever", "token": "a", "status": NSNull(), "jobCount": NSNull()], ["platform": "ashby", "token": "b", "status": "ok", "jobCount": 4], ["platform": "ashby", "token": "c", "status": "error"]]])
        XCTAssertEqual(d.boards?.map(\.readText), ["unchecked", "4 jobs", "error"])
    }

    func testTwoBoardsWithOneTokenAreTwoBoards() throws {
        let d = try Make.decode(CompanyDetail.self, ["open": [], "closed": [], "company": ["restrictions": ["EU only"], "checkedOn": "2026-12-01"], "boards": [["platform": "lever", "token": "acme"], ["platform": "ashby", "token": "acme"]]])
        XCTAssertEqual(d.boards?.map(\.id), ["lever/acme", "ashby/acme"])
        XCTAssertEqual(d.company?.restrictions, ["EU only"])
    }

    func testHowFarTheNumbersCanBeTrusted() {
        let warning = { (state: String) in Make.company("a", extra: ["coverage": ["state": state, "checkedAt": "2026-12-16T05:00:00.000Z"]]).coverage?.warning }
        XCTAssertNil(warning("ok"))
        XCTAssertNil(Make.company("a").coverage)
        XCTAssertEqual(warning("stale"), "The last read failed; these numbers are from the last good read, 2026-12-16.")
        for s in ["unchecked", "failed", "truncated", "gone"] { XCTAssertNotNil(warning(s), s) }
    }

    // MARK: the saved profile

    func testCommaSeparatedWords() {
        XCTAssertEqual(Profile.words(" Swift, Go ,, NodeJS"), ["swift", "go", "nodejs"])
        XCTAssertEqual(Profile.words(" , "), [])
    }

    func testAnEmptySavedProfileGetsTheDefaults() throws {
        let p = try Make.decode(Profile.self, [String: Any]())
        XCTAssertEqual(p, Profile())
        XCTAssertEqual(p.exclude, ["intern", "internship", "working student"])
        XCTAssertEqual(p.where, WhereFilter())
        XCTAssertEqual(p.where.mode, "worldwide")
        XCTAssertFalse(p.where.us || p.where.home || p.where.unstated)
    }

    func testAPartlySavedWhereFilterKeepsTheRestAtDefaults() throws {
        let p = try Make.decode(Profile.self, ["livesIn": "Germany", "where": ["us": true]])
        XCTAssertEqual(p.livesIn, "Germany")
        XCTAssertEqual(p.where.mode, "worldwide")
        XCTAssertTrue(p.where.us)
        XCTAssertFalse(p.where.home)
    }

    func testTheOldUSSwitchIsReadButNeverSavedOrUsed() throws {
        let p = try Make.decode(Profile.self, ["usAuthorized": true])
        XCTAssertTrue(p.legacyUSAuthorized)
        XCTAssertFalse(p.where.us, "it no longer brings US-only roles in")
        let saved = try JSONSerialization.jsonObject(with: JSONEncoder().encode(p)) as! [String: Any]
        XCTAssertNil(saved["usAuthorized"])
        XCTAssertNotNil(saved["where"])
        XCTAssertFalse(try JSONDecoder().decode(Profile.self, from: JSONEncoder().encode(p)).legacyUSAuthorized)
    }

    func testProfileRoundTrips() throws {
        let p = Make.profile(livesIn: "Brazil", regions: ["latam"]) { $0.stack = ["swift"]; $0.categories = ["swe"]; $0.include = ["ios"]; $0.where.mode = "anywhere" }
        XCTAssertEqual(try JSONDecoder().decode(Profile.self, from: JSONEncoder().encode(p)), p)
    }
}
