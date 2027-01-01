import Foundation

/// The Where filter (web/filters.ts DEFAULT_WHERE): worldwide only unless you add more.
struct WhereFilter: Codable, Equatable {
    var mode: String = "worldwide"      // "worldwide" | "anywhere"
    var us = false                      // + US-only
    var home = false                    // + roles limited to where you work from
    var unstated = false                // + roles that do not say where

    init() {}
    init(from d: Decoder) throws {
        let c = try d.container(keyedBy: CodingKeys.self)
        mode = c.saved(.mode, "worldwide", d)
        us = c.saved(.us, false, d)
        home = c.saved(.home, false, d)
        unstated = c.saved(.unstated, false, d)
    }
}

/// The person's side of matching (web/filters.ts DEFAULT_PROFILE), kept on this device.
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
        stack = c.saved(.stack, base.stack, d)
        categories = c.saved(.categories, base.categories, d)
        include = c.saved(.include, base.include, d)
        exclude = c.saved(.exclude, base.exclude, d)
        citizenship = c.saved(.citizenship, base.citizenship, d)
        languages = c.saved(.languages, base.languages, d)
        level = c.saved(.level, base.level, d)
        urgency = c.saved(.urgency, base.urgency, d)
        livesIn = c.saved(.livesIn, base.livesIn, d)
        regions = c.saved(.regions, base.regions, d)
        `where` = c.saved(.where, WhereFilter(), d)
        legacyUSAuthorized = c.saved(.usAuthorized, false, d)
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

/// Where one role can be done from, for the Where filter (web/filters.ts reachKind).
enum Reach: String, CaseIterable { case worldwide, unstated, us, home, elsewhere, office }

/// Ports of web/filters.ts, so the phone and the browser agree on every count.
enum Rules {
    static let sizes = ["1-10", "11-50", "51-250", "251-1000", "1001-5000", "5001-10000", "10000+", "unknown"]

    private static func words(_ list: [String]) -> [String] { list.map { $0.trimmingCharacters(in: .whitespaces).lowercased() }.filter { !$0.isEmpty } }
    /// Whole-word test: `(^|[^a-z0-9])w($|[^a-z0-9])`, so "us" never matches inside "australia".
    static func has(_ text: String, _ w: String) -> Bool {
        guard text.contains(w) else { return false }   // most texts: no need for the expression
        let pattern = "(^|[^a-z0-9])" + NSRegularExpression.escapedPattern(for: w) + "($|[^a-z0-9])"
        return text.range(of: pattern, options: .regularExpression) != nil
    }
    private static let officeRe = #"\b(on-?site|in[- ]office|in[- ]person|hybrid)\b"#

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

    enum Workplace: String { case remote, hybrid, onsite }
    private static let inOffice = #"\b(on-?site|in[- ]office|in[- ]person)\b"#
    /// remote, hybrid or onsite, or nil when nothing says (web/jobui.ts workplaceOf, #372). The board's
    /// own hybrid or onsite flag wins over the location line ("Remote / London"), and hybrid or office
    /// wording in the location wins over a remote flag.
    static func workplaceOf(location: String?, workplace: String?) -> Workplace? {
        let w = Workplace(rawValue: (workplace ?? "").lowercased()), loc = location ?? ""
        if w == .hybrid || w == .onsite { return w }
        if test(loc, #"\bhybrid\b"#) { return .hybrid }
        if test(loc, inOffice) { return .onsite }
        return w == .remote || test(loc, #"\b(remote|anywhere|worldwide|global(ly)?)\b"#) ? .remote : nil
    }
    /// Leaves out hybrid and office roles; a role with no workplace stated stays.
    static func isRemoteRole(location: String?, workplace: String?) -> Bool {
        let w = workplaceOf(location: location, workplace: workplace)
        return w != .hybrid && w != .onsite
    }

    private static let us = #"\b(us|u\.s\.|usa|united states|north america|americas)\b"#
    /// Every country, state, city and region the location rules know: web/facts.ts PLACE_WORDS, compared by ios/scripts/gen-parity.ts --ios.
    private static let placeWords = try! NSRegularExpression(pattern: #"\b(?:united states of america|european time ?zones?|united arab emirates|dominican republic|british columbia|asia[- ]pacific|central america|the netherlands|czech republic|european union|north carolina|south carolina|united kingdom|great britain|latin america|massachusetts|new hampshire|new york city|north america|san francisco|south america|united states|west virginia|north dakota|pennsylvania|rhode island|saskatchewan|saudi arabia|south africa|south dakota|the americas|connecticut|deutschland|el salvador|los angeles|mississippi|netherlands|new zealand|nova scotia|philippines|south korea|switzerland|bangladesh|california|costa rica|luxembourg|manchester|new jersey|new mexico|washington|amsterdam|argentina|australia|bangalore|barcelona|bengaluru|edinburgh|guatemala|hong kong|hyderabad|indonesia|lithuania|louisiana|melbourne|minnesota|new delhi|sao paulo|singapore|sri lanka|são paulo|tennessee|u\.s\.a\.|vancouver|wisconsin|americas|arkansas|brisbane|bulgaria|colombia|colorado|delaware|gurugram|honduras|illinois|kentucky|malaysia|manitoba|maryland|michigan|missouri|montreal|nebraska|new york|oklahoma|pakistan|paraguay|portland|portugal|scotland|slovakia|slovenia|tel aviv|thailand|virginia|alabama|alberta|america|arizona|armenia|atlanta|austria|belgium|bolivia|calgary|chennai|chicago|croatia|czechia|denmark|ecuador|england|estonia|finland|florida|georgia|germany|gurgaon|hamburg|holland|hungary|iceland|indiana|ireland|kutaisi|montana|morocco|nigeria|ontario|romania|seattle|tbilisi|toronto|tunisia|türkiye|ukraine|uruguay|vermont|vietnam|wyoming|alaska|austin|batumi|berlin|boston|brasil|brazil|canada|cyprus|denver|dublin|europe|france|greece|hawaii|israel|kansas|krakow|kraków|latvia|london|madrid|makati|manila|mexico|mumbai|munich|nevada|norway|oregon|ottawa|panama|poland|quebec|serbia|sweden|sydney|taguig|taiwan|the eu|turkey|u\.k\.|u\.s\.|warsaw|chile|china|egypt|ghana|idaho|india|italy|japan|kenya|korea|latam|maine|malta|miami|nepal|noida|osaka|paris|qatar|spain|texas|tokyo|wales|apac|cebu|emea|iowa|ohio|peru|pune|utah|cet|nyc|uae|usa|eu|uk|us)\b"#, options: .caseInsensitive)
    /// Whether a text names a place. "us" counts only in capitals (web/facts.ts namesPlace).
    private static func namesPlace(_ s: String) -> Bool {
        placeWords.matches(in: s, range: NSRange(s.startIndex..., in: s)).contains { m in Range(m.range, in: s).map { s[$0] != "us" } ?? false }
    }
    private static let openAlways = #"\b(?:world ?wide|all countries|any country|any ?where in the world|any ?where(?!\s+(?:in|within)\b))\b"#
    private static let openAlone = #"\b(?:any ?where|global(?:ly)?|international)\b"#
    /// Whether a location line says the role is open in every country: "US (Global team)" does not (web/facts.ts openLine).
    static func openLine(_ loc: String) -> Bool {
        if excludeSplit.firstMatch(in: loc, range: NSRange(loc.startIndex..., in: loc)) != nil { return false }
        if test(loc, openAlways) { return true }
        return loc.replacingOccurrences(of: #"\s+or\s+"#, with: ";", options: [.regularExpression, .caseInsensitive])
            .split(whereSeparator: { ";|/".contains($0) }).contains { test(String($0), openAlone) && !namesPlace(String($0)) }
    }
    /// The part of a location line before "except", "excluding" or "outside"; all of it when it has none.
    static func beforeExclusion(_ loc: String) -> String {
        excludeSplit.firstMatch(in: loc, range: NSRange(loc.startIndex..., in: loc)).flatMap { Range($0.range, in: loc) }.map { String(loc[..<$0.lowerBound]) } ?? loc
    }
    /// "Remote, excluding US": nothing before the exclusion leaves every other place open.
    private static func openBefore(_ inc: String) -> Bool { inc.range(of: "[a-z]", options: [.regularExpression, .caseInsensitive]) == nil || test(inc, openWords) }
    private static let globalTeam = #"\b(?:any ?where\s+(?:in|within)|(?:global(?:ly)?|international)(?:\s+(?:team|hq|headquarters|company|remote))?)\b"#
    private static let excludeSplit = try! NSRegularExpression(pattern: #"\b(?:except|exclud(?:ing|ed)?|not in|outside(?:\s+of)?)\b"#, options: .caseInsensitive)
    private static let ambiguous: Set<String> = ["pacific", "atlantic", "north", "south", "east", "west", "central"]

    /// Can this person apply, from a worldwide label (web/filters.ts eligibility).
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
                if openBefore(inc) || mine.contains(where: { matches(inc, $0) }) { return .yes }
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
        // line as one place, so reach and eligibility read both sides of it (web/filters.ts).
        let excludes = excludeSplit.firstMatch(in: loc, range: NSRange(loc.startIndex..., in: loc)) != nil
        if openLine(loc) {
            return WhereLabel(scope: .worldwide, regions: [], fromText: true)
        }
        let words = excludes ? loc : loc.replacingOccurrences(of: globalTeam, with: " ", options: [.regularExpression, .caseInsensitive])
        let rest = words
            .replacingOccurrences(of: #"\b(remote|fully remote|remote[- ]first|work from home|wfh|distributed)\b"#, with: " ", options: [.regularExpression, .caseInsensitive])
            .replacingOccurrences(of: #"[()\-–—:]+"#, with: " ", options: .regularExpression)
            .replacingOccurrences(of: #"\s+"#, with: " ", options: .regularExpression)
            .trimmingCharacters(in: .whitespaces)
        if rest.isEmpty { return WhereLabel(scope: .unclear, regions: [], fromText: true) }
        if excludes {
            let line = rest.replacingOccurrences(of: #"^[\s,;/|]+"#, with: "", options: .regularExpression)
                .replacingOccurrences(of: #"\s*,\s*(?=(?:except|exclud|not in|outside))"#, with: " ", options: [.regularExpression, .caseInsensitive])
            return WhereLabel(scope: .regions, regions: [line], fromText: true)
        }
        let parts = rest.replacingOccurrences(of: #"\s+(or|and)\s+"#, with: ",", options: [.regularExpression, .caseInsensitive])
            .split(whereSeparator: { ",;/|".contains($0) }).map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
        return WhereLabel(scope: .regions, regions: parts, fromText: true)
    }

    // MARK: the Where filter: worldwide first (web/filters.ts reachKind, whereShows)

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
    private static func basedIn(_ p: Profile) -> [String] {
        // Under every name a posting may use: "excluding US" is about someone in the United States.
        let c = Seeker.oneCountry(p.livesIn) ?? lives(p)
        return clean([lives(p)] + Seeker.countryNames(c) + regionsFor(c) + words(p.regions))
    }
    /// Where you can be hired from: the countries you are a citizen of and where you are.
    static func placesOf(_ p: Profile) -> [String] {
        clean(Seeker.citizenOf(p).flatMap { Seeker.countryNames($0) + regionsFor($0) } + basedIn(p))
    }
    /// The places an "except" rules you out by: where you are based, or your citizenship when that is all you gave.
    private static func excludedBy(_ p: Profile) -> [String] { lives(p).isEmpty ? placesOf(p) : basedIn(p) }

    private static let usPlace = #"\b(us|u\.s\.?|usa|united states(?: of america)?|north america|americas)\b"#
    private static let openWords = #"\b(worldwide|anywhere|global(?:ly)?|international|all countries|any country)\b"#
    private static func test(_ s: String, _ re: String) -> Bool { s.range(of: re, options: [.regularExpression, .caseInsensitive]) != nil }

    /// Where one role can be done from, from the location line and the limit read from the
    /// posting's text (facts.ts) together: a "France only" in the description is not worldwide.
    static func reach(location: String?, workplace: String?, limit: String?, _ profile: Profile) -> Reach {
        let l = textLabel(location: location, workplace: workplace)
        if l.scope == .onsiteOrHybrid { return .office }
        let listed = l.scope == .regions ? l.regions.map { $0.lowercased() } : []
        let limited = (limit ?? "").lowercased().replacingOccurrences(of: "european time zones", with: "europe")
            .components(separatedBy: ",").map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
        if listed.isEmpty && limited.isEmpty { return l.scope == .worldwide ? .worldwide : l.scope == .regions ? .elsewhere : .unstated }
        let mine = placesOf(profile), out = excludedBy(profile)
        func matches(_ r: String) -> Bool { mine.contains { has(r, $0) || (!ambiguous.contains(r) && has($0, r)) } }
        // Any one of these places will do.
        func oneOf(_ places: [String]) -> Reach {
            var open = 0, home = false, us = false
            for r in places {
                if let hit = excludeSplit.firstMatch(in: r, range: NSRange(r.startIndex..., in: r)), let hr = Range(hit.range, in: r) {
                    let inc = String(r[..<hr.lowerBound]).trimmingCharacters(in: .whitespaces), exc = String(r[hr.upperBound...])
                    if !exc.isEmpty && out.contains(where: { has(exc, $0) }) { return .elsewhere }
                    if openBefore(inc) { open += 1 } else if matches(inc) { home = true } else if test(inc, usPlace) { us = true }
                    continue
                }
                if test(r, openWords) { open += 1; continue }
                if matches(r) { home = true } else if test(r, usPlace) { us = true }
            }
            if open == places.count { return .worldwide }
            return home ? .home : us ? .us : .elsewhere
        }
        // When the location line names a place, the limit was read from that same line.
        if listed.isEmpty || limited.isEmpty || namesPlace(location ?? "") { return oneOf(listed + limited) }
        // Otherwise they are two rules, and a role has to pass both (web/filters.ts reachKind).
        let a = oneOf(listed), b = oneOf(limited)
        if b == .elsewhere || (a == .elsewhere && !listed.contains(where: { r in knownPlaces.contains { has(r, $0) } })) { return b }
        if a == .elsewhere || b == .worldwide { return a }
        return a == .us ? .us : b
    }
    /// Region and country names a limit can be judged by. A city or state is not one of them.
    private static let knownPlaces: Set<String> = Set(countryRegions.flatMap { names, regions in names.split(separator: "|").map(String.init) + regions } + ["u.s.", "u.s"])

    /// Whether roles limited to your own countries show. For a US citizen the US-only switch is the same one.
    static func homeOn(_ p: Profile) -> Bool { p.where.home || (p.where.us && Seeker.isUSCitizen(p)) }

    /// Whether the Where filter shows a role of this kind. Office roles go by the remote-only toggles.
    static func shows(_ k: Reach, _ profile: Profile) -> Bool {
        let w = profile.where
        if w.mode == "anywhere" || k == .worldwide || k == .office { return true }
        return (k == .unstated && w.unstated) || (k == .us && w.us) || (k == .home && homeOn(profile))
    }
}
