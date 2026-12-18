import Foundation
import Observation

/// Company filters, shared by every tab (web/app.js FILTERS).
struct Filters: Equatable {
    var q = ""
    var status = "all"
    var cat = "all"
    var tech = "all"
    var size = "all"
    var remote = "all"
    var watch = false
    var warn = false
    var hiring = false
    var sort = "open"

    var activeCount: Int {
        [q != "", status != "all", cat != "all", tech != "all", size != "all", remote != "all", watch, warn, hiring].filter { $0 }.count
    }
    var panelCount: Int { [cat != "all", tech != "all", size != "all", remote != "all", watch, warn, hiring].filter { $0 }.count }
}

/// What stays on this phone: the web app keeps the same things in the browser's IndexedDB.
struct Mine: Codable {
    var watch: Set<String> = ["gitlab", "automattic", "zapier"]
    var applied: Set<Int> = []
    var hidden: Set<Int> = []
    var notes: [String: String] = [:]
    var profile = Profile()
}

/// What you did with each role (web/tracker.js): applied, saved, hidden or reported, and prep time.
/// Kept apart from `Mine` (#186) so marking a role does not redraw every view that reads your
/// profile or watchlist, which made the check mark stutter in long lists.
struct Marks: Codable {
    struct Prep: Codable, Equatable { var seconds: Double = 0; var since: Date? = nil }
    var applied: Set<Int> = []
    var saved: Set<Int> = []
    var hidden: Set<Int> = []
    var reported: [Int: String] = [:]   // posting id → reason
    var prep: [Int: Prep] = [:]

    init() {}
    init(from d: Decoder) throws {
        let c = try d.container(keyedBy: CodingKeys.self)
        applied = try c.decodeIfPresent(Set<Int>.self, forKey: .applied) ?? []
        saved = try c.decodeIfPresent(Set<Int>.self, forKey: .saved) ?? []
        hidden = try c.decodeIfPresent(Set<Int>.self, forKey: .hidden) ?? []
        reported = try c.decodeIfPresent([Int: String].self, forKey: .reported) ?? [:]
        prep = try c.decodeIfPresent([Int: Prep].self, forKey: .prep) ?? [:]
    }
    /// Seconds of prep for a role, including a timer that is running now.
    func prepSeconds(_ id: Int, now: Date = Date()) -> Double {
        guard let p = prep[id] else { return 0 }
        return p.seconds + (p.since.map { now.timeIntervalSince($0) } ?? 0)
    }
}

/// The five areas, named and ordered as in the web app (#183).
enum Tab: String, CaseIterable, Hashable {
    case discover, watchlist, opportunities, applications, intelligence
    /// Names from before the areas, for -screen launch arguments.
    init?(legacy v: String) {
        switch v { case "pulse", "matrix": self = .discover; case "matches": self = .opportunities; default: self.init(rawValue: v) }
    }
}

@Observable
final class AppStore {
    static let base = URL(string: "https://borderless.cyclebyte.dev")!

    /// Sign-in, Claude key and the admin's MCP research (#188).
    let account = Account()
    let research = Research()

    // data
    var pulse: Pulse?
    var companies: [Company] = []
    var byId: [String: Company] = [:]
    var postings: [Posting] = []
    var details: [String: CompanyDetail] = [:]
    var loadError: String?
    var loading = true

    // state
    var filters = Filters() { didSet { cache = nil } }
    var tab: Tab = .discover
    var discoverCharts = false            // Discover shows the overview charts instead of the employer list
    var paths: [Tab: [String]] = [:]       // company ids pushed on each tab's stack
    var mine = Mine() { didSet { save(); if oldValue.profile != mine.profile { passCache = nil; cache = nil; candCache = nil; badgeCache = [:]; reachCache = [:] } } }
    var marks = Marks() { didSet { if let d = try? JSONEncoder().encode(marks) { Launch.defaults.set(d, forKey: "marks") } } }

    @ObservationIgnored private var cache: [Company]?
    @ObservationIgnored private var passCache: Set<Int>?
    @ObservationIgnored private var labelCache: [Int: WhereLabel] = [:]
    @ObservationIgnored private var candCache: (key: [String], list: [Posting])?
    @ObservationIgnored private var badgeCache: [Int: Badges] = [:]
    @ObservationIgnored private var reachCache: [Int: Reach] = [:]
    @ObservationIgnored private var infoCache: [Int: PostingInfo] = [:]

    init() {
        if Launch.resetData { for k in ["mine", "marks"] { Launch.defaults.removeObject(forKey: k) } }
        if let d = Launch.defaults.data(forKey: "mine"), let m = try? JSONDecoder().decode(Mine.self, from: d) { mine = m }
        // Earlier builds started with a sample profile tied to one country (#187). A profile still
        // exactly that sample was never edited, so it goes back to the empty default: nothing is
        // assumed about where you work from until you say so in Settings.
        if mine.profile.livesIn == "Philippines" && mine.profile.stack == ["javascript", "nodejs", "react", "typescript", "sql"]
            && mine.profile.categories == ["swe"] && mine.profile.legacyUSAuthorized {
            mine.profile = Profile()
        }
        if let d = Launch.defaults.data(forKey: "marks"), let m = try? JSONDecoder().decode(Marks.self, from: d) { marks = m }
        else if !mine.applied.isEmpty || !mine.hidden.isEmpty { marks.applied = mine.applied; marks.hidden = mine.hidden } // from before Marks
    }
    private func save() { if let d = try? JSONEncoder().encode(mine) { Launch.defaults.set(d, forKey: "mine") } }

    // MARK: loading
    func load() async {
        loading = true; loadError = nil
        do {
            async let p: Pulse = fetch("/api/pulse")
            async let o: OpenList = fetch("/api/open")
            let (pulse, open) = try await (p, o)
            let known = Set(pulse.companies.map(\.id))
            // Sorting 10,000 titles into role categories runs off the main thread.
            let posts: [Posting] = await Task.detached(priority: .userInitiated) {
                open.rows.compactMap { row -> Posting? in
                    var r = row
                    r.companies = (open.boards[String(r.board)] ?? []).filter(known.contains)
                    guard !r.companies.isEmpty else { return nil }
                    r.cats = Categories.of(r.title)
                    return r
                }
            }.value
            self.pulse = pulse
            self.companies = pulse.companies
            self.byId = Dictionary(uniqueKeysWithValues: pulse.companies.map { ($0.id, $0) })
            self.postings = posts
            cache = nil; passCache = nil; labelCache = [:]; candCache = nil; badgeCache = [:]; reachCache = [:]
        } catch {
            loadError = error.localizedDescription
        }
        loading = false
    }

    func detail(_ id: String) async {
        if details[id] != nil { return }
        if let d: CompanyDetail = try? await fetch("/api/companies/\(id.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? id)") { details[id] = d }
    }

    private func fetch<T: Decodable>(_ path: String) async throws -> T {
        if Launch.demoData {
            guard let data = Launch.demo(path) else { throw URLError(.fileDoesNotExist) }
            return try JSONDecoder().decode(T.self, from: data)
        }
        let (data, resp) = try await URLSession.shared.data(from: AppStore.base.appending(path: path))
        if let h = resp as? HTTPURLResponse, h.statusCode != 200 { throw URLError(.badServerResponse) }
        return try JSONDecoder().decode(T.self, from: data)
    }

    // MARK: derived
    func overlap(_ c: Company) -> [String] { c.tech.filter(mine.profile.stack.contains) }
    func fit(_ c: Company) -> Int? {
        guard !c.tech.isEmpty, !mine.profile.stack.isEmpty else { return nil }
        return min(100, 30 + overlap(c).count * 25 + (c.remote == "fully_remote" || c.remote == "remote_first" ? 15 : 0))
    }

    /// Same filter and sort as web/app.js filtered().
    var filtered: [Company] {
        if let cache { return cache }
        let f = filters, q = f.q.trimmingCharacters(in: .whitespaces).lowercased()
        let L = companies.filter { c in
            (q.isEmpty || c.name.lowercased().contains(q) || c.id.contains(q) || c.aliases.contains { $0.lowercased().contains(q) })
            && (f.status == "all" || c.status == f.status) && (f.tech == "all" || c.tech.contains(f.tech))
            && (f.size == "all" || c.size == f.size) && remoteMatches(c) && (f.cat == "all" || (c.cats?[f.cat] ?? 0) > 0)
            && (!f.watch || mine.watch.contains(c.id)) && (!f.warn || c.atsWarning) && (!f.hiring || (c.open ?? 0) > 0)
        }
        let n: (Int?) -> Int = { $0 ?? -1 }
        let sorted = L.sorted { a, b in
            let d: Int
            switch f.sort {
            case "new": d = n(b.new30) - n(a.new30) != 0 ? n(b.new30) - n(a.new30) : n(b.open) - n(a.open)
            case "recent": d = b.recent3 - a.recent3
            case "fit": d = n(fit(b)) - n(fit(a)) != 0 ? n(fit(b)) - n(fit(a)) : n(b.open) - n(a.open)
            case "updated": d = (b.updated ?? "").compare(a.updated ?? "") == .orderedDescending ? 1 : (b.updated ?? "") == (a.updated ?? "") ? 0 : -1
            case "size": d = (b.sizeIdx == 7 ? -1 : b.sizeIdx) - (a.sizeIdx == 7 ? -1 : a.sizeIdx)
            case "name": d = 0
            default: d = n(b.open) - n(a.open)
            }
            return d != 0 ? d < 0 : a.name.localizedCompare(b.name) == .orderedAscending
        }
        cache = sorted
        return sorted
    }
    private func remoteMatches(_ c: Company) -> Bool {
        switch filters.remote {
        case "all": return true
        case "remote": return c.remote == "fully_remote" || c.remote == "remote_first"
        case "unknown": return c.remote == nil
        default: return c.remote == filters.remote
        }
    }

    /// Postings at the companies shown that pass the title filters (ai-ui.js candidates).
    func candidates(_ list: [Company]) -> [Posting] {
        if passCache == nil { passCache = Set(postings.filter { Rules.passesCodeFilter($0, mine.profile) }.map(\.id)) }
        let key = list.map(\.id)
        if let c = candCache, c.key == key { return c.list }
        let ok = Set(key), pass = passCache!
        let out = postings.filter { pass.contains($0.id) && $0.companies.contains(where: ok.contains) }
        candCache = (key, out)
        return out
    }

    func label(_ id: Int, location: String?, workplace: String?) -> WhereLabel {
        if let l = labelCache[id] { return l }
        let l = Rules.textLabel(location: location, workplace: workplace)
        labelCache[id] = l
        return l
    }
    struct Badges { let label: WhereLabel; let ww: Elig; let here: Elig; let you: Elig }
    func badges(_ id: Int, location: String?, workplace: String?) -> Badges {
        if let b = badgeCache[id] { return b }
        let l = label(id, location: location, workplace: workplace)
        var here = mine.profile; here.where.us = false
        let b = Badges(label: l, ww: l.scope == .worldwide ? .yes : l.scope == .unclear ? .maybe : .no,
                      here: Rules.eligibility(l, here), you: Rules.eligibility(l, mine.profile))
        badgeCache[id] = b
        return b
    }

    // MARK: the Where filter: worldwide first (web/where.js)
    func reach(_ id: Int, location: String?, workplace: String?, limit: String?) -> Reach {
        if let r = reachCache[id] { return r }
        let r = Rules.reach(location: location, workplace: workplace, limit: limit, mine.profile)
        reachCache[id] = r
        return r
    }
    /// Whether the Where filter shows this role.
    func whereShows(_ id: Int, location: String?, workplace: String?, limit: String?) -> Bool {
        Rules.shows(reach(id, location: location, workplace: workplace, limit: limit), mine.profile)
    }
    /// How many of these roles the Where filter hides, by kind.
    func whereHidden(_ roles: [(id: Int, location: String?, workplace: String?, limit: String?)]) -> [Reach: Int] {
        var out: [Reach: Int] = [:]
        for r in roles {
            let k = reach(r.id, location: r.location, workplace: r.workplace, limit: r.limit)
            if !Rules.shows(k, mine.profile) { out[k, default: 0] += 1 }
        }
        return out
    }

    // MARK: what you do with a role (#186), as in the web app's job actions
    func toggle(_ set: WritableKeyPath<Marks, Set<Int>>, _ id: Int) {
        var m = marks
        if m[keyPath: set].contains(id) { m[keyPath: set].remove(id) } else { m[keyPath: set].insert(id) }
        marks = m
    }
    func togglePrep(_ id: Int) {
        var m = marks, p = m.prep[id] ?? .init()
        if let s = p.since { p.seconds += Date().timeIntervalSince(s); p.since = nil } else { p.since = Date() }
        m.prep[id] = p
        marks = m
    }
    func report(_ id: Int, _ reason: String) { var m = marks; m.reported[id] = reason; m.hidden.insert(id); marks = m }

    /// A posting's link and full text (/api/postings/:id), for Apply and Éleve.
    struct PostingInfo: Decodable { let url: String?; let description: String? }
    func postingInfo(_ id: Int) async -> PostingInfo? {
        if let i = infoCache[id] { return i }
        guard let i: PostingInfo = try? await fetch("/api/postings/\(id)") else { return nil }
        infoCache[id] = i
        return i
    }

    var trackMonth: String { pulse?.trackingSince.map { String($0.prefix(7)) } ?? pulse?.months.last ?? "" }

    func toggleWatch(_ id: String) { if mine.watch.contains(id) { mine.watch.remove(id) } else { mine.watch.insert(id) }; cache = nil }
    func open(_ id: String) { paths[tab, default: []].append(id) }
    func go(_ t: Tab) { tab = t }
    /// Discover, on the employer list or the overview.
    func discover(charts: Bool) { discoverCharts = charts; tab = .discover }
}
