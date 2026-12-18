import Foundation
@testable import BorderlessPulse

/// Builders for the API's shapes, so each test names only the fields it is about.
enum Make {
    static func decode<T: Decodable>(_ type: T.Type, _ json: Any) throws -> T {
        try JSONDecoder().decode(T.self, from: JSONSerialization.data(withJSONObject: json))
    }

    static func company(_ id: String, name: String? = nil, extra: [String: Any] = [:]) -> Company {
        var j: [String: Any] = ["id": id, "name": name ?? id.capitalized, "aliases": [], "size": "unknown", "status": "requires_verification",
                                "tech": [], "flags": [], "atsWarning": false, "tracked": "board"]
        for (k, v) in extra { j[k] = v }
        return try! decode(Company.self, j)
    }

    /// A row of /api/open: id, board, title, location, workplace, firstSeen, hash, limit.
    static func posting(_ id: Int, _ title: String, location: String? = "Remote", workplace: String? = "remote", limit: String? = nil,
                        companies: [String] = [], cats: [Int]? = nil) -> Posting {
        let row: [Any] = [id, 1, title, location ?? NSNull(), workplace ?? NSNull(), "2026-12-01", "h", limit ?? NSNull()]
        var p = try! decode(Posting.self, row)
        p.companies = companies
        p.cats = cats ?? Categories.of(title)
        return p
    }

    static func profile(livesIn: String = "", regions: [String] = [], _ edit: (inout Profile) -> Void = { _ in }) -> Profile {
        var p = Profile()
        p.livesIn = livesIn
        p.regions = regions
        edit(&p)
        return p
    }
}
