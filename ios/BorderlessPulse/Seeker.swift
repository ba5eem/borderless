import Foundation

/// The person's side of a match, beyond skills: citizenship, languages, level and how far below it
/// they would go. A port of web/seeker.ts (and seniorityOf in web/facts.ts); Fixtures/parity.json
/// checks both give the same answers.
enum Seeker {
    private static let aliases: [String: [String]] = [
        "united states": ["us", "usa", "u.s.", "u.s.a.", "america", "american", "united states of america", "the united states"],
        "united kingdom": ["uk", "u.k.", "britain", "british", "great britain", "england"],
        "philippines": ["the philippines", "filipino", "ph"],
        "netherlands": ["the netherlands", "holland", "dutch"],
        "germany": ["german"], "canada": ["canadian"], "australia": ["australian"], "india": ["indian"], "france": ["french"],
        "spain": ["spanish"], "brazil": ["brazilian"], "ireland": ["irish"], "mexico": ["mexican"], "nigeria": ["nigerian"],
        "czechia": ["czech republic"], "united arab emirates": ["uae"],
        "bosnia and herzegovina": ["bosnia", "bosnia-herzegovina"], "trinidad and tobago": ["trinidad"], "antigua and barbuda": ["antigua"],
        "saint kitts and nevis": ["st kitts and nevis", "st. kitts and nevis"], "são tomé and príncipe": ["sao tome and principe"],
        "saint vincent and the grenadines": ["st vincent and the grenadines", "st. vincent and the grenadines"],
    ]
    private static let canon: [String: String] = Dictionary(uniqueKeysWithValues: aliases.flatMap { k, l in l.map { ($0, k) } })
    /// Short names a job post uses for the same country.
    private static let short = ["united states": ["us", "usa", "u.s."], "united kingdom": ["uk"], "united arab emirates": ["uae"]]

    private static func regex(_ p: String) -> NSRegularExpression { try! NSRegularExpression(pattern: p, options: .caseInsensitive) }
    private static func test(_ s: String, _ re: NSRegularExpression) -> Bool { re.firstMatch(in: s, range: NSRange(s.startIndex..., in: s)) != nil }

    /// Names with an "and" of their own, which does not part two countries: the words on each side of it.
    private static let withAnd: NSRegularExpression = {
        let names = (Array(aliases.keys) + Array(canon.keys)).filter { $0.contains(" and ") }.map { n in
            n.components(separatedBy: " and ").map(NSRegularExpression.escapedPattern(for:)).joined(separator: #"\s+(?:and|&)\s+"#)
        }
        return regex(#"(?<!\p{L})(?:"# + names.joined(separator: "|") + #")(?!\p{L})"#)
    }()
    private static let and = "\u{1}"
    private static let andWord = #"\s+(?:and|&)\s+"#

    /// The countries in a "Citizenship" field ("US, Ireland"), lower case, each once.
    static func citizenOf(_ p: Profile) -> [String] {
        var text = p.citizenship
        guard !text.isEmpty else { return [] }
        for m in withAnd.matches(in: text, range: NSRange(text.startIndex..., in: text)).reversed() {
            guard let r = Range(m.range, in: text) else { continue }
            text.replaceSubrange(r, with: String(text[r]).replacingOccurrences(of: andWord, with: and, options: [.regularExpression, .caseInsensitive]))
        }
        var seen = Set<String>()
        return text.replacingOccurrences(of: #"\band\b"#, with: ",", options: [.regularExpression, .caseInsensitive])
            .split(whereSeparator: { ",;/".contains($0) })
            .map { $0.replacingOccurrences(of: and, with: " and ").trimmingCharacters(in: .whitespacesAndNewlines).lowercased() }
            .filter { !$0.isEmpty }.map { canon[$0] ?? $0 }.filter { seen.insert($0).inserted }
    }
    /// A text that is one country's name, as citizenOf writes it ("US" → "united states"), or nil.
    static func oneCountry(_ text: String) -> String? {
        var p = Profile()
        p.citizenship = text
        let at = citizenOf(p)
        return at.count == 1 ? at[0] : nil
    }
    /// Every name a posting may use for that country.
    static func countryNames(_ c: String) -> [String] { [c] + (short[c] ?? []) }
    static func isUSCitizen(_ p: Profile) -> Bool { citizenOf(p).contains("united states") }
    static func countryLabel(_ c: String) -> String {
        if let s = ["united states": "US", "united kingdom": "UK", "united arab emirates": "UAE"][c] { return s }
        // After a space or a hyphen: "Timor-Leste", "Trinidad and Tobago".
        var out = "", word = ""
        let flush = { (sep: String) in out += ((word == "and" || word == "the") && sep == " " ? word : word.prefix(1).uppercased() + word.dropFirst()) + sep; word = "" }
        for ch in c { if ch == " " || ch == "-" { flush(String(ch)) } else { word.append(ch) } }
        flush("")
        return out
    }
    /// The countries roles can be limited to and still be yours, in a word or two, or nil (web/where.ts homeName).
    static func homeName(_ p: Profile) -> String? {
        let lives = p.livesIn.trimmingCharacters(in: .whitespaces)
        var names = citizenOf(p).map(countryLabel)
        // "United States" and "US" are one country. Anything but one country's name stays as typed.
        let here = oneCountry(lives).map(countryLabel) ?? lives
        if !here.isEmpty && !names.contains(here) { names.append(here) }
        return names.isEmpty ? nil : names.count > 2 ? "your countries" : names.joined(separator: " & ")
    }

    // MARK: languages

    static let languages = ["english", "spanish", "french", "german", "portuguese", "italian", "dutch", "polish", "swedish", "norwegian", "danish", "finnish", "russian", "ukrainian", "turkish", "arabic", "hebrew", "hindi", "mandarin", "cantonese", "chinese", "japanese", "korean", "vietnamese", "thai", "indonesian", "tagalog", "romanian", "czech", "hungarian", "greek"]
    private static let languageRe = regex(#"\b("# + languages.joined(separator: "|") + #")\b"#)
    private static let either = regex(#"\bor\b|/"#)
    private static func same(_ a: String, _ b: String) -> Bool {
        let spoken: Set<String> = ["mandarin", "cantonese"]
        return a == b || (spoken.contains(a) && b == "chinese") || (spoken.contains(b) && a == "chinese") || (a == "filipino" && b == "tagalog")
    }
    /// Whether the languages a title names are ones the person has: nil when it names none or none
    /// are set. "German & English" needs both; "French or Spanish" needs one.
    static func speaks(_ title: String, _ languages: [String]) -> Bool? {
        let mine = languages.map { $0.trimmingCharacters(in: .whitespaces).lowercased() }.filter { !$0.isEmpty }
        guard !mine.isEmpty else { return nil }
        let t = title.lowercased()
        let asked = Set(languageRe.matches(in: t, range: NSRange(t.startIndex..., in: t)).compactMap { Range($0.range, in: t).map { String(t[$0]) } })
        guard !asked.isEmpty else { return nil }
        let has = { (l: String) in mine.contains { same($0, l) } }
        return asked.count > 1 && test(t, either) ? asked.contains(where: has) : asked.allSatisfy(has)
    }

    // MARK: level and how far from it

    static let levels = [("junior", "Junior"), ("mid", "Mid-level"), ("senior", "Senior"), ("lead", "Lead, staff or manager")]
    static let urgencies = [("choosy", "Only the right role"), ("open", "Open to a step down"), ("any", "I need a job now")]
    private static let seniority: [(String, NSRegularExpression)] = [
        ("intern", #"\b(intern|internship|co-?op|apprentice)\b"#),
        ("vp", #"\b(vp|vice president|svp|evp|chief|cto|ceo|cfo|coo|cmo|cpo)\b"#),
        ("director", #"\b(director|head of)\b"#),
        ("principal", #"\b(principal|distinguished|fellow)\b"#),
        ("staff", #"\bstaff\b"#),
        ("lead", #"\b(lead|team lead|tech lead)\b"#),
        ("manager", #"\bmanager\b"#),
        ("senior", #"\b(senior|sr\.?|snr)\b|\b(iii|iv|3|4)\s*$"#),
        ("junior", #"\b(junior|jr\.?|entry[- ]level|graduate|associate)\b|\b(i|1)\s*$"#),
        ("mid", #"\b(mid[- ]?level|intermediate)\b|\b(ii|2)\s*$"#),
    ].map { ($0.0, regex($0.1)) }
    /// The level a title names, or nil (web/facts.ts seniorityOf).
    static func seniorityOf(_ title: String) -> String? { seniority.first { test(title, $0.1) }?.0 }

    private static let rank = ["intern": 0, "junior": 1, "mid": 2, "senior": 3, "lead": 4, "staff": 4, "manager": 4, "principal": 4, "director": 5, "vp": 5]
    /// The lowest and highest title ranks to show, or nil with no level set.
    static func levelRange(_ p: Profile) -> ClosedRange<Int>? {
        guard let at = rank[p.level] else { return nil }
        switch p.urgency {
        case "choosy": return at...(at + 1)
        case "any": return 0...(at + 1)
        default: return (at - 1)...(at + 1)
        }
    }

    enum Unsuited: String { case level, language }
    /// Why a title does not suit this person, or nil. Only what a title says counts: "Backend
    /// Engineer" names no level, so it always stays.
    static func unsuited(_ title: String, _ p: Profile) -> Unsuited? {
        if let range = levelRange(p), let named = seniorityOf(title), let r = rank[named], !range.contains(r) { return .level }
        return speaks(title, p.languages) == false ? .language : nil
    }
}
