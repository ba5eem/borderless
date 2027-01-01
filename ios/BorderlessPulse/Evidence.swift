import Foundation

/// What a company says about where it hires, in words and never as a percentage (#388): a port of
/// companyEvidence in web/evidence.ts. An undated, stale or low-confidence source says why it is weak
/// instead of turning into a smaller number. Fixtures/parity.json checks both say the same.
struct Evidence: Equatable {
    enum Age: String { case fresh, aging, stale, undated }
    /// "Says it hires worldwide", and "Worldwide" where there is little room.
    let label: String, short: String
    let known: Bool              // some source says something about where it hires
    let updated: String?
    let confidence: String?      // high, medium, low or unverified
    let age: Age
    let notes: [String]
    let checkedOn: String?, verifiedOn: String?

    private static let policy: [String: (String, String)] = [
        "source_verified_worldwide": ("Says it hires worldwide", "Worldwide"),
        "likely_region_restricted": ("Hires in some regions only", "Some regions"),
        "requires_verification": ("Worldwide hiring not confirmed", "Unconfirmed"),
    ]
    private static let confidenceNotes = [
        "medium": "Medium confidence: a profile of this company updated in 2024 or later, or a check of its own pages more than 90 days old.",
        "low": "Low confidence: a profile of this company last updated before 2024, a company page not yet read, or a regional list.",
        "unverified": "Unverified: only a general list of remote companies names it. Nothing about this company in particular says where it hires.",
    ]
    static let flagNotes = [
        "worldwide_region_but_source_policy_is_hybrid_review_needed": "The source says “worldwide” but also “hybrid”: the two disagree.",
        "worldwide_region_but_source_policy_is_remote_friendly_review_needed": "The source says “worldwide” but only “remote-friendly”: worldwide roles may be the exception.",
        "large_enterprise_remote_roles_often_country_specific": "A large employer named only on a list: its remote roles are usually tied to a country.",
    ]

    /// `detail`: the facts that come with the company's detail, when it is loaded.
    init(_ c: Company, asOf: String, detail: CompanyDetail.Facts? = nil) {
        let p = Self.policy[c.status]
        label = p?.0 ?? "No hiring-policy evidence"
        short = p?.1 ?? "No evidence"
        known = p != nil
        updated = c.updated
        confidence = c.conf
        checkedOn = detail?.checkedOn
        verifiedOn = detail?.verifiedOn
        let y = c.updated.flatMap { Self.years($0, asOf) }
        age = c.updated == nil ? .undated : (y ?? .infinity) < 1 ? .fresh : (y ?? .infinity) < 2 ? .aging : .stale
        var notes: [String] = []
        switch age {
        case .undated: notes.append(c.status.isEmpty ? "No source says where this company hires." : "Undated: the source gives no date, so it may describe an old policy.")
        case .stale: if let y { notes.append("Stale: the source was last updated in \(Self.monthYear(c.updated)), more than \(Int(y)) years before the last scan. Policies change; read the careers page before relying on it.") }
        case .aging: notes.append("The source was last updated in \(Self.monthYear(c.updated)), over a year ago.")
        case .fresh: break
        }
        if let n = c.conf.flatMap({ Self.confidenceNotes[$0] }) { notes.append(n) }
        notes += c.flags.compactMap { Self.flagNotes[$0] }
        notes += (detail?.restrictions ?? []).map { "Restriction noted: \($0)" }
        if let o = c.ownerCheck, let on = o.on { notes.append("Checked by the site owner on \(on)\(o.note.map { ": \($0)" } ?? "").") }
        else if !c.status.isEmpty && verifiedOn == nil { notes.append("Not yet confirmed against the live careers page.") }
        self.notes = notes
    }

    /// A few words: "Worldwide · Oct 2023 · low".
    var line: String { [short, updated != nil ? Self.monthYear(updated) : known ? "undated" : nil, confidence].compactMap { $0 }.joined(separator: " · ") }
    /// Next to the label: "Jun 2025 · medium confidence".
    var weight: String { (updated != nil ? Self.monthYear(updated) : "undated") + (confidence.map { " · \($0) confidence" } ?? "") }
    /// The dates behind it, in one line.
    var dates: String {
        [updated.map { "source updated \($0)" } ?? (known ? "source undated" : nil), checkedOn.map { "looked at \($0)" }, verifiedOn.map { "confirmed on the careers page \($0)" }]
            .compactMap { $0 }.joined(separator: " · ")
    }

    private static let utc: Calendar = { var c = Calendar(identifier: .gregorian); c.timeZone = TimeZone(identifier: "UTC")!; return c }()
    /// A day from YYYY-MM-DD or YYYY-MM.
    private static func day(_ s: String) -> Date? {
        let n = s.prefix(10).split(separator: "-").compactMap { Int($0) }
        guard n.count >= 2, (1...12).contains(n[1]) else { return nil }
        return utc.date(from: DateComponents(year: n[0], month: n[1], day: n.count > 2 ? n[2] : 1))
    }
    private static func years(_ from: String, _ to: String) -> Double? {
        guard let a = day(from), let b = day(to) else { return nil }
        return b.timeIntervalSince(a) / (365.25 * 86400)
    }
    /// "Dec 2023".
    static func monthYear(_ s: String?) -> String {
        guard let s, let d = day(s) else { return "" }
        let c = utc.dateComponents([.year, .month], from: d)
        return "\(["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][(c.month ?? 1) - 1]) \(c.year ?? 0)"
    }
}
