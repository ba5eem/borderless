import Foundation

/// Whether a posting limits remote work to a place, read from its location line and its text with
/// rules and word lists only: a port of remoteLimit in web/facts.ts, for the roles research finds
/// (#373). The roles on Borderless come with it already worked out. Fixtures/parity.json checks
/// both give the same answers, for every place word and for each kind of sentence.
enum Facts {
    struct Limit: Equatable { let country: Bool; let place: String }

    private static let countries: [(String, [String])] = [
        ("United States", ["united states", "united states of america", "usa", #"u\.s\.a\."#, #"u\.s\."#, "us"]), ("Canada", ["canada"]),
        ("United Kingdom", ["united kingdom", "uk", #"u\.k\."#, "great britain", "england", "scotland", "wales"]), ("Ireland", ["ireland"]),
        ("Germany", ["germany", "deutschland"]), ("France", ["france"]), ("Spain", ["spain"]), ("Portugal", ["portugal"]), ("Italy", ["italy"]),
        ("Netherlands", ["netherlands", "the netherlands", "holland"]), ("Belgium", ["belgium"]), ("Switzerland", ["switzerland"]),
        ("Austria", ["austria"]), ("Poland", ["poland"]), ("Romania", ["romania"]), ("Sweden", ["sweden"]), ("Norway", ["norway"]),
        ("Denmark", ["denmark"]), ("Finland", ["finland"]), ("Estonia", ["estonia"]), ("Ukraine", ["ukraine"]), ("Israel", ["israel"]),
        ("Turkey", ["turkey", "türkiye"]), ("India", ["india"]), ("Pakistan", ["pakistan"]), ("Bangladesh", ["bangladesh"]),
        ("Philippines", ["philippines"]), ("Vietnam", ["vietnam"]), ("Indonesia", ["indonesia"]), ("Malaysia", ["malaysia"]),
        ("Singapore", ["singapore"]), ("Japan", ["japan"]), ("South Korea", ["south korea", "korea"]), ("China", ["china"]), ("Taiwan", ["taiwan"]),
        ("Hong Kong", ["hong kong"]), ("Australia", ["australia"]), ("New Zealand", ["new zealand"]), ("Mexico", ["mexico"]),
        ("Brazil", ["brazil", "brasil"]), ("Argentina", ["argentina"]), ("Colombia", ["colombia"]), ("Chile", ["chile"]), ("Peru", ["peru"]),
        ("South Africa", ["south africa"]), ("Nigeria", ["nigeria"]), ("Kenya", ["kenya"]), ("Egypt", ["egypt"]),
        ("United Arab Emirates", ["united arab emirates", "uae"]), ("Saudi Arabia", ["saudi arabia"]), ("Qatar", ["qatar"]), ("Morocco", ["morocco"]),
        ("Tunisia", ["tunisia"]), ("Ghana", ["ghana"]), ("Greece", ["greece"]), ("Czechia", ["czechia", "czech republic"]),
        ("Slovakia", ["slovakia"]), ("Slovenia", ["slovenia"]), ("Hungary", ["hungary"]), ("Bulgaria", ["bulgaria"]), ("Serbia", ["serbia"]),
        ("Croatia", ["croatia"]), ("Lithuania", ["lithuania"]), ("Latvia", ["latvia"]), ("Luxembourg", ["luxembourg"]), ("Malta", ["malta"]),
        ("Cyprus", ["cyprus"]), ("Iceland", ["iceland"]), ("Armenia", ["armenia"]), ("Georgia", ["tbilisi", "batumi", "kutaisi"]),
        ("Thailand", ["thailand"]), ("Sri Lanka", ["sri lanka"]), ("Nepal", ["nepal"]), ("Costa Rica", ["costa rica"]), ("Uruguay", ["uruguay"]),
        ("Paraguay", ["paraguay"]), ("Bolivia", ["bolivia"]), ("Ecuador", ["ecuador"]), ("Guatemala", ["guatemala"]), ("Panama", ["panama"]),
        ("El Salvador", ["el salvador"]), ("Honduras", ["honduras"]), ("Dominican Republic", ["dominican republic"]),
    ]
    private static let states = [
        "alabama", "alaska", "arizona", "arkansas", "california", "colorado", "connecticut", "delaware", "florida", "georgia", "hawaii", "idaho",
        "illinois", "indiana", "iowa", "kansas", "kentucky", "louisiana", "maine", "maryland", "massachusetts", "michigan", "minnesota",
        "mississippi", "missouri", "montana", "nebraska", "nevada", "new hampshire", "new jersey", "new mexico", "new york", "north carolina",
        "north dakota", "ohio", "oklahoma", "oregon", "pennsylvania", "rhode island", "south carolina", "south dakota", "tennessee", "texas", "utah",
        "vermont", "virginia", "washington", "west virginia", "wisconsin", "wyoming",
    ]
    private static let provinces = [
        "ontario", "quebec", "british columbia", "alberta", "manitoba", "saskatchewan", "nova scotia",
    ]
    /// Cities that only ever mean an office in one country.
    private static let cities: [(String, [String])] = [
       
        ("United States", ["san francisco", "new york city", "nyc", "seattle", "austin", "boston", "chicago", "denver", "los angeles", "atlanta", "miami", "portland"]),
        ("Canada", ["toronto", "vancouver", "montreal", "ottawa", "calgary"]), ("United Kingdom", ["london", "manchester", "edinburgh"]),
        ("Germany", ["berlin", "munich", "hamburg"]), ("France", ["paris"]), ("Spain", ["madrid", "barcelona"]), ("Netherlands", ["amsterdam"]),
        ("Ireland", ["dublin"]),
        ("India", ["bengaluru", "bangalore", "hyderabad", "pune", "mumbai", "chennai", "gurgaon", "gurugram", "noida", "new delhi"]),
        ("Japan", ["tokyo", "osaka"]), ("Australia", ["sydney", "melbourne", "brisbane"]), ("Singapore", []), ("Brazil", ["são paulo", "sao paulo"]),
        ("Philippines", ["manila", "cebu", "makati", "taguig"]), ("Israel", ["tel aviv"]), ("Poland", ["warsaw", "krakow", "kraków"]),
    ]
    private static let regions: [(String, [String])] = [
        ("EMEA", ["emea"]), ("APAC", ["apac", "asia[- ]pacific"]), ("LATAM", ["latam", "latin america", "south america", "central america"]),
        ("Americas", ["the americas", "americas"]), ("North America", ["north america"]), ("Europe", ["europe", "european union", "the eu", "eu"]),
        ("European time zones", ["cet", "european time ?zones?"]),
    ]

    private static func re(_ p: String, _ o: NSRegularExpression.Options = .caseInsensitive) -> NSRegularExpression { try! NSRegularExpression(pattern: p, options: o) }
    /// The first match's groups, [0] being all of it, or nil.
    private static func match(_ r: NSRegularExpression, _ s: String) -> [String]? {
        r.firstMatch(in: s, range: NSRange(s.startIndex..., in: s)).map { groups($0, s) }
    }
    private static func groups(_ m: NSTextCheckingResult, _ s: String) -> [String] {
        (0..<m.numberOfRanges).map { Range(m.range(at: $0), in: s).map { String(s[$0]) } ?? "" }
    }
    private static func alt(_ words: [String]) -> String { words.sorted { $0.count > $1.count }.joined(separator: "|") }

    private static let named = countries + [("United States", states), ("Canada", provinces)] + cities
    private static let placeRe = re(#"\b("# + alt(named.flatMap(\.1)) + #")\b"#)
    private static let regionRe = re(#"\b("# + regions.flatMap(\.1).joined(separator: "|") + #")\b"#)
    private static let isCountry = named.map { ($0.0, re("^(?:" + $0.1.joined(separator: "|") + ")$")) }
    private static let isRegion = regions.map { ($0.0, re("^(?:" + $0.1.joined(separator: "|") + ")$")) }
    /// The country, else the region, a place name means.
    private static func placeOf(_ word: String) -> Limit? {
        if let c = isCountry.first(where: { match($0.1, word) != nil }) { return Limit(country: true, place: c.0) }
        return isRegion.first { match($0.1, word) != nil }.map { Limit(country: false, place: $0.0) }
    }

    // "Paris, Texas" is not in France: a state or province right after a city says which one it is.
    // New York is left out, since "London, New York" is two places.
    private static let cityState = re(#"\b(?:"# + alt(cities.flatMap(\.1)) + #"),?\s+("# + alt((states + provinces).filter { $0 != "new york" }) + #")\b"#)
    private static let cityAbbr = re(#"\b(?:"# + alt(cities.flatMap(\.1)) + #"),\s*(WA|TX|OH|KY|NY|NJ|FL|OR|AZ|WI|MI|ON|BC|QC)\b"#)
    private static let canadian = Set(provinces + ["on", "bc", "qc"])
    private static let inGeorgia = re(#"\b(tbilisi|batumi|kutaisi)\b"#), georgia = re(#"\bgeorgia\b"#), america = re(#"\bamerica\b"#)
    private static let usInCapitals = re(#"\bUS\b|\bU\.S\."#, [])

    /// The places one part of a location line names: a country first, else every region in it.
    private static func placesIn(_ part: String, _ loc: String) -> [Limit] {
        if match(inGeorgia, loc) != nil && match(georgia, part) != nil { return [Limit(country: true, place: "Georgia")] }
        if let st = match(cityState, part) ?? match(cityAbbr, part) { return [Limit(country: true, place: canadian.contains(st[1].lowercased()) ? "Canada" : "United States")] }
        if let m = match(placeRe, part) {
            // "us" alone is the pronoun, unless it is in capitals somewhere.
            if m[1] == "us" && match(usInCapitals, part) == nil { return [] }
            return placeOf(m[1]).map { [$0] } ?? []
        }
        let found = regionRe.matches(in: part, range: NSRange(part.startIndex..., in: part)).compactMap { placeOf(groups($0, part)[1]) }
        // "America" by itself is the US; in "Latin America" it is part of a region's name.
        return found.isEmpty && match(america, part) != nil ? [Limit(country: true, place: "United States")] : found
    }

    private static let place = "(?:the )?((?:" + alt(named.flatMap(\.1) + regions.flatMap(\.1)) + "))"
    /// Sentences that tie a remote role to a place, and whether each says who can apply rather than where some people are.
    private static let rules: [(re: NSRegularExpression, forAll: Bool, overWorldwide: Bool)] = [
        (re(#"\bremote\s*(?:\(|[-–—:,]|\s)\s*(?:within|in|from|across|throughout|based in|only in|inside)\s+"# + place + #"\b"#), false, true),
        (re(#"\b(?:must|should|need to|will need to|required to|are required to)\s+(?:be\s+)?(?:located|based|living|reside|residing|live|a resident)\s+(?:in|within)\s+"# + place + #"\b"#), true, true),
        (re(#"\b(?:candidates|applicants|employees|you)\s+(?:must\s+)?(?:located|based|residing|living)\s+in\s+"# + place + #"\b"#), false, false),
        (re(#"\b(?:only|exclusively)\s+(?:open to|hiring|accepting applications from|considering)\s+(?:candidates\s+|applicants\s+|people\s+)?(?:located\s+|based\s+|residing\s+)?(?:in|from|within)\s+"# + place + #"\b"#), true, true),
        (re(#"\b(?:legally\s+)?(?:authori[sz]ed|eligible|permitted)\s+to\s+work\s+(?:in|for)\s+"# + place + #"\b"#), true, true),
        (re(#"\b"# + place + #"[- ]based\s+(?:remote|candidates|applicants|role|position|employees)\b"#), false, false),
        (re(#"\bremote\s*,?\s*"# + place + #"\s*(?:only)\b"#), true, false),
        (re(#"\bthis (?:role|position|job) is (?:only )?(?:open|available) (?:to candidates )?(?:in|within) "# + place + #"\b"#), true, false),
    ]
    private static let worldwide = re(#"\b(anywhere in the world|work from anywhere|worldwide|globally|global remote|remote[- ]global|any country|any location|fully distributed across the (?:world|globe)|from anywhere)\b"#)
    private static let notWorldwide = re(#"\b(?:not|isn't|is not)\s+(?:open\s+)?(?:worldwide|globally)\b"#)

    /// Where remote work is limited to, or nil when nothing says it is.
    static func remoteLimit(location: String, description: String) -> Limit? {
        let loc = location.trimmingCharacters(in: .whitespacesAndNewlines)
        let open = Rules.openLine(loc)
        // The location line first: "Remote - US", "Massachusetts Remote", "Remote (Canada)", or a city.
        if !loc.isEmpty && !open {
            // "Remote, excluding US" is not limited to the US: only what comes before is a place to be.
            let parts = Rules.beforeExclusion(loc).replacingOccurrences(of: #"\s+or\s+"#, with: ";", options: [.regularExpression, .caseInsensitive])
                .split(whereSeparator: { ";|/".contains($0) }).map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
            var found: [Limit] = []
            for p in parts.flatMap({ placesIn($0, loc) }) where !found.contains(where: { $0.place == p.place }) { found.append(p) }
            if found.count == 1 { return found[0] }
            if found.count > 1 { return Limit(country: false, place: found.map(\.place).joined(separator: ", ")) }
        }
        guard !description.isEmpty else { return nil }
        // Says worldwide somewhere: only an explicit "must be located in" overrules it.
        if match(worldwide, description) != nil && match(notWorldwide, description) == nil
            && !rules.contains(where: { $0.overWorldwide && match($0.re, description) != nil }) { return nil }
        for r in rules {
            // A location line that says worldwide is only overruled by words that set a rule.
            if open && !r.forAll { continue }
            guard let word = match(r.re, description)?[1] else { continue }
            if word.lowercased() == "us" && word != "US" { continue }   // "join us in …"
            if let p = placeOf(word) { return p }
        }
        return nil
    }
}
