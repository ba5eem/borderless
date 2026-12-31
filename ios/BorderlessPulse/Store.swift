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
    var startup = false
    var sort = "open"

    var activeCount: Int {
        [q != "", status != "all", cat != "all", tech != "all", size != "all", remote != "all", watch, warn, hiring, startup].filter { $0 }.count
    }
    var panelCount: Int { [cat != "all", tech != "all", size != "all", remote != "all", watch, warn, hiring, startup].filter { $0 }.count }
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

/// What every open role is sorted by, worked out off the main thread (#234, #235, #236): the title
/// filters and place rules are regular expressions, and running them over 10,000 roles while a
/// screen draws made each tab wait for them.
struct RoleIndex {
    var pass: Set<Int> = []
    var reach: [Int: Reach] = [:]
    var badges: [Int: AppStore.Badges] = [:]

    static func build(_ postings: [Posting], _ profile: Profile) -> RoleIndex {
        struct Place: Hashable { let location: String?; let workplace: String?; let limit: String? }
        var here = profile; here.where.us = false
        var out = RoleIndex()
        // Many roles share a place, and the answer depends on the place alone.
        var seen: [Place: (Reach, AppStore.Badges)] = [:]
        for p in postings {
            if Rules.passesCodeFilter(p, profile) { out.pass.insert(p.id) }
            let k = Place(location: p.location, workplace: p.workplace, limit: p.limit)
            let v = seen[k] ?? {
                let l = Rules.textLabel(location: p.location, workplace: p.workplace)
                return (Rules.reach(location: p.location, workplace: p.workplace, limit: p.limit, profile), AppStore.Badges(l, profile, here))
            }()
            seen[k] = v
            out.reach[p.id] = v.0; out.badges[p.id] = v.1
        }
        return out
    }

    /// The parts of a profile the index is built from: a change to anything else keeps it.
    struct Key: Equatable {
        let categories: [String], include: [String], exclude: [String], citizenship: String, livesIn: String, regions: [String], us: Bool
        let languages: [String], level: String, urgency: String
        init(_ p: Profile) { categories = p.categories; include = p.include; exclude = p.exclude; citizenship = p.citizenship; livesIn = p.livesIn; regions = p.regions; us = p.where.us
            languages = p.languages; level = p.level; urgency = p.urgency }
    }
}

/// On the main actor, as everything the screens read: a list replaced from another thread while a
/// screen draws from it can crash (#320). Loading, decoding and indexing run elsewhere.
@MainActor @Observable
final class AppStore {
    nonisolated static let base = URL(string: "https://borderless.cyclebyte.dev")!

    /// Sign-in, Claude key and the admin's MCP research (#188).
    let account = Account()
    let research = Research()

    // data
    var pulse: Pulse?
    var companies: [Company] = []
    var byId: [String: Company] = [:]
    var postings: [Posting] = [] { didSet { byCompany = nil; postingById = nil; candCache = nil; matchCache = nil } }
    /// The open roles load after the companies: screens show first and fill in (#236).
    var rolesReady = false
    var rolesError: String?
    /// Moves when the role index has been worked out again, so the screens reading it redraw.
    private(set) var rolesVersion = 0
    var details: [String: CompanyDetail] = [:]
    var loadError: String?
    var loading = true

    // state
    var filters = Filters() { didSet { cache = nil } }
    var tab: Tab = .discover
    var discoverCharts = false            // Discover shows the overview charts instead of the employer list
    var paths: [Tab: [String]] = [:]       // company ids pushed on each tab's stack
    var mine = Mine() { didSet {
        save()
        if oldValue.profile.stack != mine.profile.stack || oldValue.watch != mine.watch { cache = nil }
        if RoleIndex.Key(oldValue.profile) != RoleIndex.Key(mine.profile) { reindex() }
    } }
    var marks = Marks() { didSet { if let d = try? JSONEncoder().encode(marks) { Launch.defaults.set(d, forKey: "marks") } } }

    @ObservationIgnored private var cache: [Company]?
    @ObservationIgnored private var passCache: Set<Int>?
    @ObservationIgnored private var labelCache: [Int: WhereLabel] = [:]
    @ObservationIgnored private var candCache: (key: [String], list: [Posting])?
    @ObservationIgnored private var matchCache: (key: MatchKey, result: Matches)?
    @ObservationIgnored private var byCompany: [String: [Posting]]?
    @ObservationIgnored private var postingById: [Int: Posting]?
    @ObservationIgnored private var indexing: Task<Void, Never>?
    @ObservationIgnored private var fetching: Set<String> = []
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

    /// Shows the companies as soon as they are here, then the open roles. What the last launch
    /// saved is shown at once, while today's data loads.
    func load() async {
        loading = true; loadError = nil; rolesError = nil
        if pulse == nil, let saved: Pulse = await Self.saved("/api/pulse") { show(saved) }
        async let p: Pulse = Self.fetch("/api/pulse")
        async let o: OpenList = Self.fetch("/api/open")
        if !rolesReady, let known = known, let saved: OpenList = await Self.saved("/api/open") { await show(saved, known) }
        do { show(try await p) } catch { if pulse == nil { loadError = error.localizedDescription } }
        if let known {
            do { await show(try await o, known) } catch { if !rolesReady { rolesError = error.localizedDescription } }
        }
        loading = false
    }
    private var known: Set<String>? { pulse == nil ? nil : Set(byId.keys) }

    private func show(_ p: Pulse) {
        pulse = p
        companies = p.companies
        byId = Dictionary(p.companies.map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a })
        cache = nil; candCache = nil; matchCache = nil
    }

    private func show(_ open: OpenList, _ known: Set<String>) async {
        let profile = mine.profile
        // Sorting 10,000 titles into role categories, and what the filters say of each, runs off the main thread.
        let (posts, index) = await Task.detached(priority: .userInitiated) { () -> ([Posting], RoleIndex) in
            let posts = open.rows.compactMap { row -> Posting? in
                var r = row
                r.companies = (open.boards[String(r.board)] ?? []).filter(known.contains)
                guard !r.companies.isEmpty else { return nil }
                r.cats = Categories.of(r.title)
                return r
            }
            return (posts, RoleIndex.build(posts, profile))
        }.value
        postings = posts
        labelCache = [:]
        use(index)
        rolesReady = true
        if RoleIndex.Key(profile) != RoleIndex.Key(mine.profile) { reindex() }
    }

    private func use(_ i: RoleIndex) {
        passCache = i.pass; reachCache = i.reach; badgeCache = i.badges
        candCache = nil; matchCache = nil
        rolesVersion += 1
    }

    /// After a profile change: the lists stay as they are until the new answer is worked out in the
    /// background. Before the roles are loaded there is nothing to keep, so it starts over.
    private func reindex() {
        guard rolesReady else { passCache = nil; candCache = nil; matchCache = nil; badgeCache = [:]; reachCache = [:]; return }
        indexing?.cancel()
        indexing = Task { @MainActor [weak self] in
            try? await Task.sleep(nanoseconds: 120_000_000)   // typing a country is one change, not eleven
            guard !Task.isCancelled, let self else { return }
            let posts = self.postings, profile = self.mine.profile
            let index = await Task.detached(priority: .userInitiated) { RoleIndex.build(posts, profile) }.value
            guard !Task.isCancelled else { return }
            self.use(index)
        }
    }

    func detail(_ id: String) async { await details([id]) }

    /// Loads these companies' details side by side and shows them together: one redraw, not one each.
    func details(_ ids: [String]) async {
        let need = ids.filter { details[$0] == nil && fetching.insert($0).inserted }
        guard !need.isEmpty else { return }
        var got: [String: CompanyDetail] = [:]
        await withTaskGroup(of: (String, CompanyDetail?).self) { group in
            var rest = need[...]
            func next() {
                guard let id = rest.popFirst() else { return }
                group.addTask { (id, try? await Self.fetch("/api/companies/\(id.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? id)")) }
            }
            for _ in 0..<6 { next() }
            while let (id, d) = await group.next() { if let d { got[id] = d }; next() }
        }
        fetching.subtract(need)
        if !got.isEmpty { details.merge(got) { _, new in new } }
    }

    /// Reads and decodes off the main thread. The two big lists are kept for the next launch.
    nonisolated private static func fetch<T: Decodable>(_ path: String) async throws -> T {
        if Launch.demoData {
            guard let data = Launch.demo(path) else { throw URLError(.fileDoesNotExist) }
            return try JSONDecoder().decode(T.self, from: data)
        }
        let (data, resp) = try await URLSession.shared.data(from: AppStore.base.appending(path: path))
        if let h = resp as? HTTPURLResponse, h.statusCode != 200 { throw URLError(.badServerResponse) }
        let value = try JSONDecoder().decode(T.self, from: data)
        if let file = savedFile(path) { try? data.write(to: file, options: .atomic) }
        return value
    }
    nonisolated private static func savedFile(_ path: String) -> URL? {
        guard !Launch.demoData, path == "/api/pulse" || path == "/api/open" else { return nil }
        return FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first?
            .appendingPathComponent("last-\(path.split(separator: "/").last ?? "").json")
    }
    /// What the last launch loaded, or nil.
    nonisolated private static func saved<T: Decodable>(_ path: String) async -> T? {
        guard let file = savedFile(path), let data = try? Data(contentsOf: file) else { return nil }
        return try? JSONDecoder().decode(T.self, from: data)
    }

    // MARK: derived
    func overlap(_ c: Company) -> [String] { c.tech.filter(mine.profile.stack.contains) }
    func fit(_ c: Company) -> Int? {
        guard !c.tech.isEmpty, !mine.profile.stack.isEmpty else { return nil }
        return min(100, 30 + overlap(c).count * 25 + (c.remote == "fully_remote" || c.remote == "remote_first" ? 15 : 0))
    }

    /// Same filter and sort as web/app.js filtered().
    var filtered: [Company] {
        // Read before the cache, so a screen that gets the cached list still follows every change to it.
        let f = filters, companies = companies
        if f.watch || f.sort == "fit" { _ = mine }
        if let cache { return cache }
        let q = f.q.trimmingCharacters(in: .whitespaces).lowercased()
        let L = companies.filter { c in
            (q.isEmpty || c.name.lowercased().contains(q) || c.id.contains(q) || c.aliases.contains { $0.lowercased().contains(q) })
            && (f.status == "all" || c.status == f.status) && (f.tech == "all" || c.tech.contains(f.tech))
            && (f.size == "all" || c.size == f.size) && remoteMatches(c) && (f.cat == "all" || (c.cats?[f.cat] ?? 0) > 0)
            && (!f.watch || mine.watch.contains(c.id)) && (!f.warn || c.atsWarning) && (!f.hiring || (c.open ?? 0) > 0) && (!f.startup || c.startup != nil)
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
        _ = rolesVersion
        if passCache == nil { passCache = Set(postings.filter { Rules.passesCodeFilter($0, mine.profile) }.map(\.id)) }
        let key = list.map(\.id)
        if let c = candCache, c.key == key { return c.list }
        let ok = Set(key), pass = passCache!
        let out = postings.filter { pass.contains($0.id) && $0.companies.contains(where: ok.contains) }
        candCache = (key, out)
        return out
    }

    /// The open roles at one company, and one role by its id.
    func openRoles(at company: String) -> [Posting] {
        let postings = postings
        if byCompany == nil {
            var d: [String: [Posting]] = [:]
            for p in postings { for c in p.companies { d[c, default: []].append(p) } }
            byCompany = d
        }
        return byCompany?[company] ?? []
    }
    func posting(_ id: Int) -> Posting? {
        let postings = postings
        if postingById == nil { postingById = Dictionary(postings.map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a }) }
        return postingById?[id]
    }

    /// Opportunities: the roles to list, in order, and what the Where filter hid.
    struct Match: Identifiable { let p: Posting; let b: Badges; var id: Int { p.id } }
    struct Matches { var rows: [Match] = []; var candidates = 0; var shown = 0; var hidden: [Reach: Int] = [:] }
    struct MatchOptions: Equatable { var sort = "best"; var newOnly = false; var hideApplied = false; var showHidden = false }
    private struct MatchKey: Equatable { let companies: [String]; let options: MatchOptions; let place: WhereFilter; let applied: Set<Int>; let hidden: Set<Int>; let version: Int }
    func matches(_ o: MatchOptions) -> Matches {
        let list = filtered
        let key = MatchKey(companies: list.map(\.id), options: o, place: mine.profile.where, applied: o.hideApplied ? marks.applied : [],
                           hidden: o.showHidden ? [] : marks.hidden, version: rolesVersion)
        if let c = matchCache, c.key == key { return c.result }
        let since = pulse?.trackingSince ?? ""
        var out = Matches()
        for p in candidates(list) {
            out.candidates += 1
            let k = reach(p.id, location: p.location, workplace: p.workplace, limit: p.limit)
            guard Rules.shows(k, mine.profile) else { out.hidden[k, default: 0] += 1; continue }
            out.shown += 1
            if key.applied.contains(p.id) || key.hidden.contains(p.id) || (o.newOnly && !(p.firstSeen > since)) { continue }
            out.rows.append(Match(p: p, b: badges(p.id, location: p.location, workplace: p.workplace)))
        }
        let rank: (Match) -> Int = { $0.b.you == .yes ? 0 : $0.b.you == .maybe ? 1 : 2 }
        let newer: (Match, Match) -> Bool = { a, b in a.p.firstSeen != b.p.firstSeen ? a.p.firstSeen > b.p.firstSeen : a.p.id > b.p.id }
        switch o.sort {
        case "new": out.rows.sort(by: newer)
        case "company":
            let name = byId.mapValues(\.name)
            out.rows.sort { a, b in
                let x = name[a.p.companies[0]] ?? "", y = name[b.p.companies[0]] ?? ""
                return x != y ? x < y : newer(a, b)
            }
        default: out.rows.sort { a, b in rank(a) != rank(b) ? rank(a) < rank(b) : newer(a, b) }
        }
        matchCache = (key, out)
        return out
    }

    func label(_ id: Int, location: String?, workplace: String?) -> WhereLabel {
        if let l = labelCache[id] { return l }
        let l = Rules.textLabel(location: location, workplace: workplace)
        labelCache[id] = l
        return l
    }
    struct Badges {
        let label: WhereLabel; let ww: Elig; let here: Elig; let you: Elig
        /// `here`: the same profile without the US switch.
        init(_ l: WhereLabel, _ profile: Profile, _ here: Profile) {
            label = l
            ww = l.scope == .worldwide ? .yes : l.scope == .unclear ? .maybe : .no
            self.here = Rules.eligibility(l, here)
            you = Rules.eligibility(l, profile)
        }
    }
    func badges(_ id: Int, location: String?, workplace: String?) -> Badges {
        if let b = badgeCache[id] { return b }
        let l = label(id, location: location, workplace: workplace)
        var here = mine.profile; here.where.us = false
        let b = Badges(l, mine.profile, here)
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

    /// A posting's link and full text (/api/postings/:id), for Apply.
    struct PostingInfo: Decodable { let url: String?; let description: String? }
    func postingInfo(_ id: Int) async -> PostingInfo? {
        if let i = infoCache[id] { return i }
        guard let i: PostingInfo = try? await Self.fetch("/api/postings/\(id)") else { return nil }
        infoCache[id] = i
        return i
    }

    var trackMonth: String { pulse?.trackingSince.map { String($0.prefix(7)) } ?? pulse?.months.last ?? "" }

    func toggleWatch(_ id: String) { if mine.watch.contains(id) { mine.watch.remove(id) } else { mine.watch.insert(id) } }
    func open(_ id: String) { paths[tab, default: []].append(id) }
    func go(_ t: Tab) { tab = t }
    /// Discover, on the employer list or the overview.
    func discover(charts: Bool) { discoverCharts = charts; tab = .discover }
}
