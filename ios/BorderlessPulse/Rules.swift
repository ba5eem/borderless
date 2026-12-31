import Foundation

/// The Where filter (web/filters.js DEFAULT_WHERE): worldwide only unless you add more.
struct WhereFilter: Codable, Equatable {
    var mode: String = "worldwide"      // "worldwide" | "anywhere"
    var us = false                      // + US-only
    var home = false                    // + roles limited to where you work from
    var unstated = false                // + roles that do not say where

    init() {}
    init(from d: Decoder) throws {
        let c = try d.container(keyedBy: CodingKeys.self)
        mode = try c.decodeIfPresent(String.self, forKey: .mode) ?? "worldwide"
        us = try c.decodeIfPresent(Bool.self, forKey: .us) ?? false
        home = try c.decodeIfPresent(Bool.self, forKey: .home) ?? false
        unstated = try c.decodeIfPresent(Bool.self, forKey: .unstated) ?? false
    }
}

/// The person's side of matching (web/filters.js DEFAULT_PROFILE), kept on this device.
struct Profile: Codable, Equatable {
    /// "Swift, Go" as typed in Settings, as the words to match on.
    static func words(_ text: String) -> [String] {
        text.split(separator: ",").map { $0.trimmingCharacters(in: .whitespaces).lowercased() }.filter { !$0.isEmpty }
    }

    var stack: [String] = []
    var categories: [String] = []
    var include: [String] = []
    var exclude: [String] = ["intern", "internship", "working student"]
    var citizenship: String = ""        // countries you are a citizen of, "United States, Ireland"
    var livesIn: String = ""            // the country you are based in, if you stay in one
    var languages: [String] = []        // a title that names another one is left out
    var level: String = ""              // Seeker.levels; empty = every level
    var urgency: String = ""            // Seeker.urgencies: how far below your level to look
    var regions: [String] = []
    var `where` = WhereFilter()
    /// The old "US work rights" switch, read from profiles saved before the Where filter only to
    /// recognise the untouched sample profile (Store.swift). It no longer brings US-only roles in.
    private(set) var legacyUSAuthorized = false

    enum CodingKeys: String, CodingKey { case stack, categories, include, exclude, citizenship, livesIn, languages, level, urgency, regions, `where`, usAuthorized }
    init() {}
    init(from d: Decoder) throws {
        let c = try d.container(keyedBy: CodingKeys.self)
        let base = Profile()
        stack = try c.decodeIfPresent([String].self, forKey: .stack) ?? base.stack
        categories = try c.decodeIfPresent([String].self, forKey: .categories) ?? base.categories
        include = try c.decodeIfPresent([String].self, forKey: .include) ?? base.include
        exclude = try c.decodeIfPresent([String].self, forKey: .exclude) ?? base.exclude
        citizenship = try c.decodeIfPresent(String.self, forKey: .citizenship) ?? base.citizenship
        languages = try c.decodeIfPresent([String].self, forKey: .languages) ?? base.languages
        level = try c.decodeIfPresent(String.self, forKey: .level) ?? base.level
        urgency = try c.decodeIfPresent(String.self, forKey: .urgency) ?? base.urgency
        livesIn = try c.decodeIfPresent(String.self, forKey: .livesIn) ?? base.livesIn
        regions = try c.decodeIfPresent([String].self, forKey: .regions) ?? base.regions
        `where` = try c.decodeIfPresent(WhereFilter.self, forKey: .where) ?? WhereFilter()
        legacyUSAuthorized = try c.decodeIfPresent(Bool.self, forKey: .usAuthorized) ?? false
    }
    func encode(to e: Encoder) throws {
        var c = e.container(keyedBy: CodingKeys.self)
        try c.encode(stack, forKey: .stack); try c.encode(categories, forKey: .categories)
        try c.encode(include, forKey: .include); try c.encode(exclude, forKey: .exclude)
        try c.encode(citizenship, forKey: .citizenship); try c.encode(languages, forKey: .languages)
        try c.encode(level, forKey: .level); try c.encode(urgency, forKey: .urgency)
        try c.encode(livesIn, forKey: .livesIn); try c.encode(regions, forKey: .regions)
        try c.encode(`where`, forKey: .where)
    }
}

/// Where one role can be done from, for the Where filter (web/filters.js reachKind).
enum Reach: String, CaseIterable { case worldwide, unstated, us, home, elsewhere, office }

/// Ports of web/filters.js, so the phone and the browser agree on every count.
enum Rules {
    static let sizes = ["1-10", "11-50", "51-250", "251-1000", "1001-5000", "5001-10000", "10000+", "unknown"]

    private static func words(_ list: [String]) -> [String] { list.map { $0.trimmingCharacters(in: .whitespaces).lowercased() }.filter { !$0.isEmpty } }
    /// Whole-word test: `(^|[^a-z0-9])w($|[^a-z0-9])`, so "us" never matches inside "australia".
    static func has(_ text: String, _ w: String) -> Bool {
        guard text.contains(w) else { return false }   // most texts: no need for the expression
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
        if Seeker.unsuited(p.title, profile) != nil { return false }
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
        let mine = placesOf(profile)
        // No country or region set: a place limit is shown, not used to rule the role out.
        if mine.isEmpty { return .maybe }
        let regions = l.regions.map { $0.lowercased() }
        let out = excludedBy(profile)
        // A citizen may work there, but a role can still ask you to live there: maybe, once you
        // have said you are based somewhere else.
        let here = lives(profile).isEmpty ? mine : basedIn(profile)
        var byPassport = false
        func matches(_ r: String, _ m: String) -> Bool { has(r, m) || (!ambiguous.contains(r) && has(m, r)) }
        for r in regions {
            let range = NSRange(r.startIndex..., in: r)
            if let hit = excludeSplit.firstMatch(in: r, range: range), let hr = Range(hit.range, in: r) {
                let inc = String(r[..<hr.lowerBound]).trimmingCharacters(in: .whitespaces), exc = String(r[hr.upperBound...])
                if !exc.isEmpty && out.contains(where: { has(exc, $0) }) { return .no }
                // "Worldwide except X" is open to everyone else.
                if !inc.isEmpty && (inc.range(of: #"\b(worldwide|anywhere|global)\b"#, options: .regularExpression) != nil || mine.contains(where: { matches(inc, $0) })) { return .yes }
                continue
            }
            if here.contains(where: { matches(r, $0) }) { return .yes }
            if mine.contains(where: { matches(r, $0) }) { byPassport = true }
        }
        if byPassport { return .maybe }
        if profile.where.us && regions.contains(where: { r in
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
        // "Anywhere except the US" is not open to someone in the US: an exclusion keeps the whole
        // line as one place, so reach and eligibility read both sides of it (web/filters.js).
        let excludes = excludeSplit.firstMatch(in: loc, range: NSRange(loc.startIndex..., in: loc)) != nil
        if !excludes && loc.range(of: #"\b(worldwide|anywhere|global(ly)?|international|all countries)\b"#, options: [.regularExpression, .caseInsensitive]) != nil {
            return WhereLabel(scope: .worldwide, regions: [], fromText: true)
        }
        let rest = loc
            .replacingOccurrences(of: #"\b(remote|fully remote|remote[- ]first|work from home|wfh|distributed)\b"#, with: " ", options: [.regularExpression, .caseInsensitive])
            .replacingOccurrences(of: #"[()\-–—:]+"#, with: " ", options: .regularExpression)
            .replacingOccurrences(of: #"\s+"#, with: " ", options: .regularExpression)
            .trimmingCharacters(in: .whitespaces)
        if rest.isEmpty { return WhereLabel(scope: .unclear, regions: [], fromText: true) }
        if excludes { return WhereLabel(scope: .regions, regions: [rest], fromText: true) }
        let parts = rest.replacingOccurrences(of: #"\s+(or|and)\s+"#, with: ",", options: [.regularExpression, .caseInsensitive])
            .split(whereSeparator: { ",;/|".contains($0) }).map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
        return WhereLabel(scope: .regions, regions: parts, fromText: true)
    }

    // MARK: the Where filter: worldwide first (web/filters.js reachKind, whereShows)

    private static let countryRegions: [(String, [String])] = [
        ("austria|belgium|bulgaria|croatia|cyprus|czechia|czech republic|denmark|estonia|finland|france|germany|greece|hungary|ireland|italy|latvia|lithuania|luxembourg|malta|netherlands|poland|portugal|romania|slovakia|slovenia|spain|sweden", ["europe", "eu", "emea"]),
        ("united kingdom|uk|great britain|england|scotland|wales|norway|switzerland|iceland|serbia|ukraine|albania|bosnia and herzegovina|north macedonia|montenegro|moldova", ["europe", "emea"]),
        ("philippines|indonesia|vietnam|viet nam|thailand|malaysia|singapore|myanmar|cambodia|laos|brunei", ["apac", "asia", "asia pacific", "southeast asia"]),
        ("india|pakistan|bangladesh|sri lanka|nepal", ["apac", "asia", "asia pacific", "south asia"]),
        ("japan|south korea|korea|china|taiwan|hong kong|mongolia", ["apac", "asia", "asia pacific", "east asia"]),
        ("australia|new zealand", ["apac", "asia pacific", "oceania", "anz"]),
        ("united arab emirates|uae|saudi arabia|qatar|bahrain|kuwait|oman|israel|jordan|lebanon|turkey|türkiye", ["emea", "middle east", "mena"]),
        ("egypt|morocco|tunisia|algeria", ["emea", "africa", "mena"]),
        ("nigeria|kenya|south africa|ghana|uganda|rwanda|ethiopia|tanzania|senegal|cameroon|zimbabwe|zambia", ["emea", "africa"]),
        ("united states|usa|us|canada", ["north america", "americas"]),
        ("mexico", ["north america", "americas", "latam", "latin america"]),
        ("brazil|argentina|chile|colombia|peru|uruguay|paraguay|bolivia|ecuador|venezuela|costa rica|panama|guatemala|el salvador|honduras|nicaragua|dominican republic|puerto rico", ["americas", "latam", "latin america", "south america"]),
    ]
    private static let broad: Set<String> = ["worldwide", "anywhere", "global", "remote", "international"]
    private static let regionsByCountry: [String: [String]] = {
        var out: [String: [String]] = [:]
        for (names, regions) in countryRegions { for n in names.split(separator: "|") { out[String(n)] = regions } }
        return out
    }()
    /// The regions a country is part of: Germany → Europe and EMEA, the Philippines → APAC.
    static func regionsFor(_ country: String) -> [String] {
        regionsByCountry[country.trimmingCharacters(in: .whitespaces).lowercased()] ?? []
    }
    private static func clean(_ list: [String]) -> [String] {
        var seen = Set<String>()
        return list.filter { !$0.isEmpty && !broad.contains($0) && seen.insert($0).inserted }
    }
    private static func lives(_ p: Profile) -> String { p.livesIn.trimmingCharacters(in: .whitespaces).lowercased() }
    /// Where you are: the country you are based in, its regions and any regions you added.
    private static func basedIn(_ p: Profile) -> [String] { clean([lives(p)] + regionsFor(lives(p)) + words(p.regions)) }
    /// Where you can be hired from: the countries you are a citizen of and where you are.
    static func placesOf(_ p: Profile) -> [String] {
        clean(Seeker.citizenOf(p).flatMap { Seeker.countryNames($0) + regionsFor($0) } + basedIn(p))
    }
    /// The places an "except" rules you out by: where you are based, or your citizenship when that is all you gave.
    private static func excludedBy(_ p: Profile) -> [String] { lives(p).isEmpty ? placesOf(p) : basedIn(p) }

    private static let usPlace = #"\b(us|u\.s\.?|usa|united states(?: of america)?|north america)\b"#
    private static let openWords = #"\b(worldwide|anywhere|global(?:ly)?|international|all countries|any country)\b"#
    private static func test(_ s: String, _ re: String) -> Bool { s.range(of: re, options: [.regularExpression, .caseInsensitive]) != nil }

    /// Where one role can be done from, from the location line and the limit read from the
    /// posting's text (facts.js) together: a "France only" in the description is not worldwide.
    static func reach(location: String?, workplace: String?, limit: String?, _ profile: Profile) -> Reach {
        let l = textLabel(location: location, workplace: workplace)
        if l.scope == .onsiteOrHybrid { return .office }
        var places = l.scope == .regions ? l.regions.map { $0.lowercased() } : []
        if let limit, !limit.isEmpty { places += limit.lowercased().components(separatedBy: ",").map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty } }
        if places.isEmpty { return l.scope == .worldwide ? .worldwide : l.scope == .regions ? .elsewhere : .unstated }
        let mine = placesOf(profile), out = excludedBy(profile)
        func matches(_ r: String) -> Bool { mine.contains { has(r, $0) || (!ambiguous.contains(r) && has($0, r)) } }
        var open = 0, home = false, us = false
        for r in places {
            if let hit = excludeSplit.firstMatch(in: r, range: NSRange(r.startIndex..., in: r)), let hr = Range(hit.range, in: r) {
                let inc = String(r[..<hr.lowerBound]).trimmingCharacters(in: .whitespaces), exc = String(r[hr.upperBound...])
                if !exc.isEmpty && out.contains(where: { has(exc, $0) }) { return .elsewhere }
                if test(inc, openWords) { open += 1 } else if !inc.isEmpty && matches(inc) { home = true } else if test(inc, usPlace) { us = true }
                continue
            }
            if test(r, openWords) { open += 1; continue }
            if matches(r) { home = true } else if test(r, usPlace) { us = true }
        }
        if open == places.count { return .worldwide }
        return home ? .home : us ? .us : .elsewhere
    }

    /// Whether roles limited to your own countries show. For a US citizen the US-only switch is the same one.
    static func homeOn(_ p: Profile) -> Bool { p.where.home || (p.where.us && Seeker.isUSCitizen(p)) }

    /// Whether the Where filter shows a role of this kind. Office roles go by the remote-only toggles.
    static func shows(_ k: Reach, _ profile: Profile) -> Bool {
        let w = profile.where
        if w.mode == "anywhere" || k == .worldwide || k == .office { return true }
        return (k == .unstated && w.unstated) || (k == .us && w.us) || (k == .home && homeOn(profile))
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
