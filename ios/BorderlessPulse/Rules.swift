import Foundation

/// The person's side of matching (web/filters.js DEFAULT_PROFILE), kept on this device.
struct Profile: Codable, Equatable {
    var stack: [String] = []
    var categories: [String] = []
    var include: [String] = []
    var exclude: [String] = ["intern", "internship", "working student"]
    var livesIn: String = ""
    var regions: [String] = ["worldwide", "anywhere", "global", "apac", "asia", "asia pacific", "southeast asia"]
    var usAuthorized: Bool = false
}

/// Ports of web/filters.js, so the phone and the browser agree on every count.
enum Rules {
    static let sizes = ["1-10", "11-50", "51-250", "251-1000", "1001-5000", "5001-10000", "10000+", "unknown"]

    private static func words(_ list: [String]) -> [String] { list.map { $0.trimmingCharacters(in: .whitespaces).lowercased() }.filter { !$0.isEmpty } }
    /// Whole-word test: `(^|[^a-z0-9])w($|[^a-z0-9])`, so "us" never matches inside "australia".
    static func has(_ text: String, _ w: String) -> Bool {
        let pattern = "(^|[^a-z0-9])" + NSRegularExpression.escapedPattern(for: w) + "($|[^a-z0-9])"
        return text.range(of: pattern, options: .regularExpression) != nil
    }
    private static let officeRe = #"\b(on-?site|in[- ]office|hybrid)\b"#

    /// Step 1: title and location wording. True if the posting is worth a closer look.
    static func passesCodeFilter(_ p: Posting, _ profile: Profile) -> Bool {
        let title = p.title.lowercased()
        let inc = words(profile.include), exc = words(profile.exclude)
        if !profile.categories.isEmpty {
            let mine = p.cats.map { Categories.all[$0].key }
            if !mine.contains(where: profile.categories.contains) { return false }
        }
        if !inc.isEmpty && !inc.contains(where: { has(title, $0) }) { return false }
        if exc.contains(where: { has(title, $0) }) { return false }
        if p.workplace == "onsite" || p.workplace == "hybrid" { return false }
        if (p.location ?? "").lowercased().range(of: officeRe, options: .regularExpression) != nil { return false }
        return true
    }

    private static let us = #"\b(us|u\.s\.|usa|united states|north america|americas)\b"#
    private static let excludeSplit = try! NSRegularExpression(pattern: #"\b(?:except|exclud(?:ing|ed)?|not in|outside(?:\s+of)?)\b"#, options: .caseInsensitive)
    private static let ambiguous: Set<String> = ["pacific", "atlantic", "north", "south", "east", "west", "central"]

    /// Can this person apply, from a worldwide label (web/filters.js eligibility).
    static func eligibility(_ l: WhereLabel, _ profile: Profile) -> Elig {
        switch l.scope {
        case .worldwide: return .yes
        case .onsiteOrHybrid: return .no
        case .unclear: return .maybe
        case .regions: break
        }
        let regions = l.regions.map { $0.lowercased() }
        let lives = profile.livesIn.lowercased()
        let mine = (words(profile.regions) + [lives]).filter { !$0.isEmpty }
        func matches(_ r: String, _ m: String) -> Bool { has(r, m) || (!ambiguous.contains(r) && has(m, r)) }
        for r in regions {
            let range = NSRange(r.startIndex..., in: r)
            if let hit = excludeSplit.firstMatch(in: r, range: range), let hr = Range(hit.range, in: r) {
                let inc = String(r[..<hr.lowerBound]).trimmingCharacters(in: .whitespaces), exc = String(r[hr.upperBound...])
                if !exc.isEmpty && ((!lives.isEmpty && has(exc, lives)) || mine.contains(where: { has(exc, $0) })) { return .no }
                if !inc.isEmpty && mine.contains(where: { matches(inc, $0) }) { return .yes }
                continue
            }
            if mine.contains(where: { matches(r, $0) }) { return .yes }
        }
        if profile.usAuthorized && regions.contains(where: { r in
            excludeSplit.firstMatch(in: r, range: NSRange(r.startIndex..., in: r)) == nil && r.range(of: us, options: [.regularExpression, .caseInsensitive]) != nil
        }) { return .maybe }
        return .no
    }

    /// What the location line alone says. Shown dashed, never counted as checked.
    static func textLabel(location: String?, workplace: String?) -> WhereLabel {
        let loc = (location ?? "").trimmingCharacters(in: .whitespaces)
        if workplace == "onsite" || workplace == "hybrid" || loc.range(of: officeRe, options: [.regularExpression, .caseInsensitive]) != nil {
            return WhereLabel(scope: .onsiteOrHybrid, regions: [], fromText: true)
        }
        if loc.range(of: #"\b(worldwide|anywhere|global(ly)?|international|all countries)\b"#, options: [.regularExpression, .caseInsensitive]) != nil {
            return WhereLabel(scope: .worldwide, regions: [], fromText: true)
        }
        let rest = loc
            .replacingOccurrences(of: #"\b(remote|fully remote|remote[- ]first|work from home|wfh|distributed)\b"#, with: " ", options: [.regularExpression, .caseInsensitive])
            .replacingOccurrences(of: #"[()\-–—:]+"#, with: " ", options: .regularExpression)
            .trimmingCharacters(in: .whitespaces)
        if rest.isEmpty { return WhereLabel(scope: .unclear, regions: [], fromText: true) }
        let parts = rest.replacingOccurrences(of: #"\s+(or|and)\s+"#, with: ",", options: [.regularExpression, .caseInsensitive])
            .split(whereSeparator: { ",;/|".contains($0) }).map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
        return WhereLabel(scope: .regions, regions: parts, fromText: true)
    }

    /// Worldwide-evidence strength shown on the profile (web/app.js eligibility()).
    static func evidenceScore(_ c: Company) -> Int {
        switch c.status {
        case "source_verified_worldwide": return c.conf == "medium" ? 70 : 50
        case "requires_verification": return 20
        default: return 10
        }
    }
}
