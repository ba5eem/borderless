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

enum Tab: String, CaseIterable, Hashable { case pulse, matrix, matches, watchlist }

@Observable
final class AppStore {
    static let base = URL(string: "https://borderless.cyclebyte.dev")!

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
    var tab: Tab = .pulse
    var paths: [Tab: [String]] = [:]       // company ids pushed on each tab's stack
    var mine = Mine() { didSet { save(); if oldValue.profile != mine.profile { passCache = nil; cache = nil } } }

    @ObservationIgnored private var cache: [Company]?
    @ObservationIgnored private var passCache: Set<Int>?
    @ObservationIgnored private var labelCache: [Int: WhereLabel] = [:]

    init() {
        if let d = UserDefaults.standard.data(forKey: "mine"), let m = try? JSONDecoder().decode(Mine.self, from: d) { mine = m }
        // Earlier builds started with a sample profile tied to one country (#187). A profile still
        // exactly that sample was never edited, so it goes back to the empty default: nothing is
        // assumed about where you work from until you say so in Settings.
        if mine.profile.livesIn == "Philippines" && mine.profile.stack == ["javascript", "nodejs", "react", "typescript", "sql"]
            && mine.profile.categories == ["swe"] && mine.profile.usAuthorized {
            mine.profile = Profile()
        }
    }
    private func save() { if let d = try? JSONEncoder().encode(mine) { UserDefaults.standard.set(d, forKey: "mine") } }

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
            cache = nil; passCache = nil; labelCache = [:]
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
        let ok = Set(list.map(\.id)), pass = passCache!
        return postings.filter { pass.contains($0.id) && $0.companies.contains(where: ok.contains) }
    }

    func label(_ id: Int, location: String?, workplace: String?) -> WhereLabel {
        if let l = labelCache[id] { return l }
        let l = Rules.textLabel(location: location, workplace: workplace)
        labelCache[id] = l
        return l
    }
    struct Badges { let label: WhereLabel; let ww: Elig; let here: Elig; let you: Elig }
    func badges(_ id: Int, location: String?, workplace: String?) -> Badges {
        let l = label(id, location: location, workplace: workplace)
        var here = mine.profile; here.usAuthorized = false
        return Badges(label: l, ww: l.scope == .worldwide ? .yes : l.scope == .unclear ? .maybe : .no,
                      here: Rules.eligibility(l, here), you: Rules.eligibility(l, mine.profile))
    }

    var trackMonth: String { pulse?.trackingSince.map { String($0.prefix(7)) } ?? pulse?.months.last ?? "" }

    func toggleWatch(_ id: String) { if mine.watch.contains(id) { mine.watch.remove(id) } else { mine.watch.insert(id) }; cache = nil }
    func open(_ id: String) { paths[tab, default: []].append(id) }
    func go(_ t: Tab) { tab = t }
}
