import Foundation

/// Telling one opening from another across boards and providers: a port of web/dedupe.ts (#166, #373).
/// Two results are the same opening when they share the requisition in their job system's link, one
/// the employer states, or the application link itself. The same title alone is never proof.
enum Dedupe {
    private static func re(_ p: String) -> NSRegularExpression { try! NSRegularExpression(pattern: p, options: .caseInsensitive) }
    private static func match(_ r: NSRegularExpression, _ s: String) -> [String]? {
        r.firstMatch(in: s, range: NSRange(s.startIndex..., in: s)).map { m in (0..<m.numberOfRanges).map { Range(m.range(at: $0), in: s).map { String(s[$0]) } ?? "" } }
    }
    private static let tracking = re(#"^(utm_.*|ref|refs?rc|referr?er|source|src|gh_src|lever-(source|origin|via)|fbclid|gclid|dclid|msclkid|mc_[ce]id|_hs(enc|mi)|hsa_.*|igshid|trk|trkinfo|trackingid|tracking_id|campaign|cmp|share|si|feature|li_fat_id|via|from|origin|channel|medium|_ga|_gl)$"#)
    /// Hosts that list other employers' jobs: their link is a copy, not the employer's own posting.
    private static let board = re(#"(^|\.)(himalayas\.app|jobicy\.com|hiringcafe\.com|jobradar\.ai|jobs\.workable\.com|devglobaljobs\.com|linkedin\.com|indeed\.com|glassdoor\.com|ziprecruiter\.com|remoteok\.com|weworkremotely\.com|remotive\.com|wellfound\.com|otta\.com|welcometothejungle\.com|builtin\.com|dice\.com)$"#)

    static func squash(_ s: String) -> String {
        String(String.UnicodeScalarView(s.lowercased().decomposedStringWithCompatibilityMapping.unicodeScalars.filter { ("a"..."z").contains($0) || ("0"..."9").contains($0) }))
    }

    private static func web(_ u: String) -> URLComponents? {
        guard var c = URLComponents(string: u.trimmingCharacters(in: .whitespacesAndNewlines)), ["http", "https"].contains(c.scheme?.lowercased()), let h = c.host, !h.isEmpty else { return nil }
        c.host = h.lowercased().hasPrefix("www.") ? String(h.lowercased().dropFirst(4)) : h.lowercased()
        return c
    }

    /// The application link without tracking parameters, fragment, "www." or a trailing /apply.
    static func canonicalLink(_ u: String) -> String? {
        guard var c = web(u) else { return nil }
        c.scheme = "https"
        c.fragment = nil
        let q = (c.queryItems ?? []).filter { match(tracking, $0.name) == nil }.sorted { $0.name < $1.name }
        c.queryItems = q.isEmpty ? nil : q
        var path = c.percentEncodedPath
        while path.hasSuffix("/") { path.removeLast() }
        if path.lowercased().hasSuffix("/apply") { path.removeLast(6) }
        while path.hasSuffix("/") { path.removeLast() }
        c.percentEncodedPath = path
        return c.string
    }

    private static let ats: [(host: NSRegularExpression, path: NSRegularExpression, key: (_ host: String, _ m: [String]) -> String)] = [
        (re(#"(^|\.)greenhouse\.io$"#), re(#"/jobs/(\d+)"#), { _, m in "greenhouse:\(m[1])" }),
        (re(#"^jobs\.lever\.co$"#), re(#"^/[^/]+/([0-9a-f-]{36})"#), { _, m in "lever:\(m[1].lowercased())" }),
        (re(#"^jobs\.ashbyhq\.com$"#), re(#"^/[^/]+/([0-9a-f-]{36})"#), { _, m in "ashby:\(m[1].lowercased())" }),
        (re(#"^apply\.workable\.com$"#), re(#"^/([^/]+)/j/([0-9A-Z]{6,12})"#), { _, m in "workable:\(m[1].lowercased()):\(m[2].uppercased())" }),
        (re(#"^jobs\.smartrecruiters\.com$"#), re(#"^/([^/]+)/(\d{6,})"#), { _, m in "smartrecruiters:\(m[1].lowercased()):\(m[2])" }),
        (re(#"\.myworkdayjobs\.com$"#), re(#"_((?:JR|R|REQ)?-?\d{3,}(?:-\d+)?)(?:-\d+)?/*$"#), { h, m in "workday:\(h):\(m[1].uppercased())" }),
        (re(#"\.recruitee\.com$"#), re(#"^/o/([^/]+)"#), { h, m in "recruitee:\(h):\(m[1].lowercased())" }),
        (re(#"\.teamtailor\.com$"#), re(#"/jobs/(\d+)"#), { h, m in "teamtailor:\(h):\(m[1])" }),
        (re(#"\.breezy\.hr$"#), re(#"^/p/([0-9a-f]{8,})"#), { _, m in "breezy:\(m[1].lowercased())" }),
    ]
    private static let bamboo = re(#"/(?:careers|jobs)/(?:view\.php)?(\d+)?"#)

    /// The requisition a job system's link points at, as "ats:id", or nil.
    static func requisitionKey(_ u: String) -> String? {
        guard let c = web(u), let host = c.host else { return nil }
        let path = c.path, q = { (k: String) in c.queryItems?.first { $0.name == k }?.value }
        if let g = q("gh_jid"), !g.isEmpty, g.allSatisfy({ ("0"..."9").contains($0) }) { return "greenhouse:\(g)" }
        let first = String(host.prefix { $0 != "." })
        for a in ats where match(a.host, host) != nil { if let m = match(a.path, path) { return a.key(first, m) } }
        if host.hasSuffix(".bamboohr.com"), let m = match(bamboo, path), let id = m[1].isEmpty ? q("id") : m[1], !id.isEmpty { return "bamboohr:\(first):\(id)" }
        return nil
    }

    /// Every key that identifies an opening. A stated requisition counts only together with the employer.
    static func keys(url: String, company: String, requisition: String?) -> [String] {
        let rid = squash(requisition ?? ""), co = squash(company)
        return [requisitionKey(url).map { "req:\($0)" }, rid.count >= 3 && !co.isEmpty ? "rid:\(co):\(rid)" : nil, canonicalLink(url).map { "link:\($0)" }].compactMap { $0 }
    }

    /// Whether a link is the employer's own posting (its site or its job system) rather than a job board's copy.
    static func isOwn(_ u: String) -> Bool { web(u)?.host.map { match(board, $0) == nil } ?? false }

    /// Groups of rows that share any key, each as indexes, in the order their first row came.
    static func groups(_ keys: [[String]]) -> [[Int]] {
        var parent = Array(keys.indices), owner: [String: Int] = [:]
        func find(_ i: Int) -> Int { var i = i; while parent[i] != i { i = parent[i] }; return i }
        for (i, ks) in keys.enumerated() {
            for k in ks {
                if let o = owner[k] { let a = find(i), b = find(o); if a != b { parent[max(a, b)] = min(a, b) } } else { owner[k] = i }
            }
        }
        var by: [Int: [Int]] = [:]
        for i in keys.indices { by[find(i), default: []].append(i) }
        return by.keys.sorted().map { by[$0]! }
    }
}
