import Foundation

// Shapes of the public read-only API (scanner/src/api.ts). Optional where the server sends null.

struct Pulse: Decodable {
    let asOf: String
    let trackingSince: String?
    let lastScan: LastScan?
    let months: [String]
    let days: [String]
    let depts: [Dept]
    let companies: [Company]

    /// What a screen draws from before the data is here, so none has to insist that it is (#320).
    static let empty = Pulse(asOf: "", trackingSince: nil, lastScan: nil, months: [], days: [], depts: [], companies: [])

    struct LastScan: Decodable { let day: String?; let finishedAt: String? }
    struct Dept: Decodable, Hashable { let key: String; let label: String }
}

struct Company: Decodable, Identifiable, Hashable {
    let id: String
    let name: String
    let aliases: [String]
    let site: String?
    let careers: String?
    let size: String
    let remote: String?
    let status: String
    let conf: String?
    let basis: String?
    let updated: String?
    let ev: String?
    let quote: String?
    let tech: [String]
    let flags: [String]
    let atsWarning: Bool
    let culture: String?
    let hq: HQ?
    let startup: Startup?        // nil: not known to be a startup
    let us: USCitizen?           // nil: not in the US-citizen research
    let ownerCheck: OwnerCheck?  // the site owner looked at the evidence
    let coverage: Coverage?      // how far the numbers can be trusted
    let tracked: String          // "board" | "page" | "none"
    let cats: [String: Int]?
    let page: Page?
    let open: Int?
    let undated: Int?
    let depts: [Int]?
    let months: [[Int]]?
    let daily: [[Int]]?          // [new, closed] per day in Pulse.days
    let new7: Int?
    let new30: Int?
    let closed30: Int?

    struct USCitizen: Decodable, Hashable { let abroad: Bool? }
    struct OwnerCheck: Decodable, Hashable { let on: String?; let note: String? }
    struct HQ: Decodable, Hashable { let city: String?; let country: String? }
    /// What the startup research says (scanner/src/api.ts startupFacts); every part may be unknown.
    struct Startup: Decodable, Hashable {
        let founded: Int?; let team: String?; let stage: String?; let detail: String?; let source: String?
        /// "Startup · founded 2021 · Series B · team of 254", leaving out what is not known (web/startup.ts startupText).
        var text: String {
            let size = team.flatMap { $0.split(whereSeparator: { "(;".contains($0) }).first }.map { $0.trimmingCharacters(in: .whitespaces) } ?? ""
            return ["Startup", founded.map { "founded \($0)" }, stage, size.isEmpty ? nil : "team of \(size)"].compactMap { $0 }.joined(separator: " · ")
        }
    }
    struct Page: Decodable, Hashable { let url: String?; let status: String?; let changedOn: String?; let none: Bool? }

    static func == (a: Company, b: Company) -> Bool { a.id == b.id }
    func hash(into h: inout Hasher) { h.combine(id) }

    // Derived, as web/app.ts derive()
    var monthTotals: [Int]? { months?.map { $0.reduce(0, +) } }
    var recent3: Int { monthTotals.map { $0.suffix(3).reduce(0, +) } ?? -1 }
    var sizeIdx: Int { Rules.sizes.firstIndex(of: size) ?? 7 }
}

/// When a company's board or careers page was last read, and how that went (web/types.ts Coverage).
struct Coverage: Decodable, Hashable {
    let state: String; let checkedAt: String?
    /// What that means for the numbers, or nil when they are good (web/jobui.ts coverageText).
    var warning: String? {
        switch state {
        case "unchecked": return "Not read yet: the scan has not reached it, so the number of roles is unknown."
        case "failed": return "Could not be read yet, so the number of roles is unknown."
        case "stale": return "The last read failed; these numbers are from the last good read\(checkedAt.map { ", \($0.prefix(10))" } ?? "")."
        case "truncated": return "The board lists more roles than were read."
        case "gone": return "The careers address now leads to the front page."
        default: return nil
        }
    }
}

/// /api/open: every open posting, compact (fields + rows).
struct OpenList: Decodable {
    let boards: [String: [String]]
    let rows: [Posting]
}

struct Posting: Decodable, Identifiable, Hashable {
    let id: Int
    let board: Int
    let title: String
    let location: String?
    let workplace: String?
    let firstSeen: String
    /// The place the posting's text limits remote work to ("France"), or nil (facts.ts).
    let limit: String?
    var companies: [String] = []
    var cats: [Int] = []

    // Rows are arrays in the order of OpenList.fields: id, board, title, location, workplace, firstSeen, hash, limit.
    // A server from before `limit` sends seven fields.
    init(from decoder: Decoder) throws {
        var c = try decoder.unkeyedContainer()
        id = try c.decode(Int.self)
        board = try c.decode(Int.self)
        title = try c.decode(String.self)
        location = try c.decodeIfPresent(String.self)
        workplace = try c.decodeIfPresent(String.self)
        firstSeen = try c.decode(String.self)
        if !c.isAtEnd { _ = try c.decodeIfPresent(String.self) }   // hash
        limit = c.isAtEnd ? nil : try c.decodeIfPresent(String.self)
    }
    static func == (a: Posting, b: Posting) -> Bool { a.id == b.id }
    func hash(into h: inout Hasher) { h.combine(id) }
}

/// /api/companies/:id
struct CompanyDetail: Decodable {
    let open: [Job]
    let closed: [Job]
    let daily: [Day]?
    let news: [News]?
    let boards: [Board]?
    let page: PageDetail?
    let company: Facts?

    /// The evidence facts that come only with the detail.
    struct Facts: Decodable { let restrictions: [String]?; let checkedOn: String?; let verifiedOn: String? }
    struct Day: Decodable, Hashable { let day: String; let opened: Int; let closed: Int }
    struct News: Decodable, Hashable { let title: String; let url: String?; let day: String; let approx: Bool? }
    struct Board: Decodable, Hashable, Identifiable { let platform: String; let token: String
        /// Two job systems can use the same token for one company (#384).
        var id: String { "\(platform)/\(token)" }
        /// nil until the board has been read for the first time (#319).
        let status: String?; let jobCount: Int?
        var readText: String { status == "ok" ? "\(jobCount ?? 0) jobs" : status ?? "unchecked" }
    }
    struct PageDetail: Decodable { let url: String?; let roles: [PageRole]?; let none: Bool? }
    struct PageRole: Decodable, Hashable { let title: String; let url: String? }
}

struct Job: Decodable, Identifiable, Hashable {
    let id: Int
    let title: String
    let url: String?
    let location: String?
    let workplace: String?
    let cats: [String]?
    let posted: String?
    let postedApprox: Bool?
    let firstSeen: String?
    let closedOn: String?
    let state: String?
    let facts: Facts?

    /// What the posting's text says (facts.ts); only the remote limit is read here.
    struct Facts: Decodable, Hashable {
        struct Limit: Decodable, Hashable { let `where`: String? }
        let limit: Limit?
    }
    var limit: String? { facts?.limit?.where }
}

/// A worldwide label: from Claude, the owner, or (when neither) read from the location text.
struct WhereLabel: Hashable {
    enum Scope: String { case worldwide, regions, unclear, onsiteOrHybrid = "onsite_or_hybrid" }
    var scope: Scope
    var regions: [String]
    var fromText: Bool
}

enum Elig: String { case yes, maybe, no }
