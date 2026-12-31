import SwiftUI

private let FLAGS: [String: String] = [
    "worldwide_evidence_older_than_2024": "Worldwide evidence is older than 2024; policy may have changed",
    "worldwide_region_but_source_policy_is_hybrid_review_needed": "Source says “worldwide” but policy “hybrid”: contradictory",
    "worldwide_region_but_source_policy_is_remote_friendly_review_needed": "“Worldwide” but only remote-friendly; worldwide roles may be the exception",
    "large_enterprise_remote_roles_often_country_specific": "Large enterprise; remote roles are usually tied to a country",
    "company_size_unknown": "Company size is unknown in the source list",
    "jobs_url_is_homepage_no_careers_page_found": "Jobs URL is the homepage; no careers page found",
    "no_direct_careers_page_jobs_url_is_third_party_platform": "No direct careers page; jobs URL is a third-party platform",
    "merged_duplicate_rows": "Merged from duplicate rows in the source list",
    "website_uses_http": "Website uses a legacy http:// URL",
]
private let REMOTE: [String: String] = ["fully_remote": "Fully remote", "remote_first": "Remote-first", "remote_friendly": "Remote-friendly", "hybrid": "Hybrid"]

/// Full-screen company profile, pushed on the tab's navigation stack (the desktop's right panel).
struct CompanyView: View {
    @Environment(AppStore.self) private var store
    @Environment(\.horizontalSizeClass) private var hsc
    let id: String
    private let remoteOnly = true // Borderless is remote-only: no toggle (#171)
    @State private var roleCat = "all"
    @State private var lim = 25
    @State private var showClosed = false

    var body: some View {
        if let c = store.byId[id] { content(c) } else { Text("Company not found.").foregroundStyle(T.mut) }
    }

    @ViewBuilder private func content(_ c: Company) -> some View {
        let d = store.details[c.id]
        let roles: [RoleItem] = d.map { $0.open.map(RoleItem.init(job:)) } ?? store.openRoles(at: c.id).map(RoleItem.init(posting:))
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                head(c)
                kpis(c)
                let cols = hsc == .regular ? [GridItem(.flexible(), spacing: 0, alignment: .top), GridItem(.flexible(), spacing: 0, alignment: .top)] : [GridItem(.flexible(), alignment: .top)]
                LazyVGrid(columns: cols, spacing: 0) {
                    evidenceSec(c, roles)
                    profileSec(c)
                    heatSec(c)
                    activitySec(c, d)
                    if let dept = deptSec(c) { dept }
                }
                rolesSec(c, d, roles)
                researchSec(c, d)
                if let news = d?.news, !news.isEmpty {
                    Sec("News and releases", right: { Tag(kind: .real, text: "Feeds") }) {
                        VStack(spacing: 0) { ForEach(news.prefix(4), id: \.self) { n in
                            HStack(alignment: .top) { link(n.title, n.url); Spacer(); Text(fmtDay(n.day)).font(T.mono(11)).foregroundStyle(T.mut) }.padding(.vertical, 8)
                        } }
                    }
                }
            }
        }
        .background(T.bg)
        .navigationTitle(c.name)
        .navigationBarTitleDisplayMode(.inline)
        .toolbarBackground(T.bg, for: .navigationBar)
        .toolbarBackground(.visible, for: .navigationBar)
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                let w = store.mine.watch.contains(c.id)
                // No background of its own (#184): the toolbar already draws one (a capsule on
                // iOS 26), so a square box here showed a square on an oval. The star carries the state.
                Button { store.toggleWatch(c.id) } label: {
                    HStack(spacing: 6) {
                        Image(systemName: w ? "star.fill" : "star").foregroundStyle(w ? T.gold : T.fg2)
                        Text(w ? "Watching" : "Watch").foregroundStyle(w ? T.gold : T.fg2)
                    }
                    .font(T.sans(14, w ? .semibold : .regular))
                    .padding(.horizontal, 4)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel(w ? "Stop watching" : "Watch")
            }
        }
        .task { await store.detail(c.id) }
    }

    private func link(_ text: String, _ url: String?) -> some View {
        Group {
            if let url, url.hasPrefix("http"), let u = URL(string: url) { Link(destination: u) { Text(text).font(T.sans(13.5)).foregroundStyle(T.blue).multilineTextAlignment(.leading) } }
            else { Text(text).font(T.sans(13.5)) }
        }
    }

    private func head(_ c: Company) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(c.name).font(.system(size: 26, weight: .bold).width(.condensed))
            HStack(spacing: 14) {
                if let s = c.site, let u = URL(string: s), s.hasPrefix("http") { Link(destination: u) { Label(s.replacingOccurrences(of: #"^https?://(www\.)?"#, with: "", options: .regularExpression).trimmingCharacters(in: CharacterSet(charactersIn: "/")), systemImage: "arrow.up.right").labelStyle(TrailingIcon()) } }
                if let s = c.careers, let u = URL(string: s), s.hasPrefix("http") { Link(destination: u) { Label("Careers", systemImage: "arrow.up.right").labelStyle(TrailingIcon()) } }
                if let s = c.culture, let u = URL(string: s), s.hasPrefix("http") { Link(destination: u) { Label("Culture", systemImage: "arrow.up.right").labelStyle(TrailingIcon()) } }
            }.font(T.sans(13)).foregroundStyle(T.blue)
            FlowRow(spacing: 6) {
                Glyph(c: c).padding(.top, 4)
                Text(statusLabel(c.status)).font(T.sans(13, .semibold))
                Text("· \(c.conf ?? "unknown") confidence").font(T.sans(13)).foregroundStyle(T.mut)
                Text("· " + (c.updated.map { String($0.prefix(7)) } ?? "undated")).font(T.mono(11.5)).foregroundStyle(T.mut).padding(.top, 1)
            }
            if let s = c.startup {
                HStack(alignment: .top, spacing: 6) {
                    StartupMark(c: c).accessibilityHidden(true).padding(.top, 3)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(s.text)
                        if let d = s.detail { Text(d).foregroundStyle(T.mut) }
                        if let src = s.source, src.hasPrefix("http"), let u = URL(string: src) { Link("Source", destination: u).foregroundStyle(T.blue) }
                    }
                }.font(T.sans(12.5)).foregroundStyle(T.fg2)
            }
            if let hq = c.hq { Text("HQ · " + [hq.city, hq.country].compactMap { $0 }.joined(separator: ", ")).font(T.sans(12.5)).foregroundStyle(T.mut) }
            if c.atsWarning {
                HStack(alignment: .top, spacing: 8) {
                    Image(systemName: "exclamationmark.triangle")
                    (Text("ATS warning. ").bold() + Text("Applications go through a third-party platform; your résumé is parsed by software before a person sees it."))
                }
                .font(T.sans(12.5)).foregroundStyle(T.gold).padding(10).frame(maxWidth: .infinity, alignment: .leading).overlay(Rectangle().strokeBorder(T.goldLine))
            }
        }
        .padding(.horizontal, T.pad).padding(.vertical, 14)
        .overlay(alignment: .bottom) { Rectangle().fill(T.line).frame(height: 1) }
    }

    private func kpis(_ c: Company) -> some View {
        let board = c.tracked == "board"
        return HStack(spacing: 0) {
            kpi("Open", c.open.map(String.init) ?? "?", T.fg)
            Rectangle().fill(T.line).frame(width: 1)
            kpi("New 30d", board ? "\(c.new30 ?? 0)" : "–", board ? T.green2 : T.mut)
            Rectangle().fill(T.line).frame(width: 1)
            kpi("Closed 30d", board ? "\(c.closed30 ?? 0)" : "–", board ? T.red2 : T.mut)
            Rectangle().fill(T.line).frame(width: 1)
            kpi("Source", board ? "Job board" : c.tracked == "page" ? "Careers pg" : "None", T.fg, small: true)
        }
        .frame(height: 64)
        .overlay(alignment: .bottom) { Rectangle().fill(T.line).frame(height: 1) }
    }
    private func kpi(_ k: String, _ v: String, _ col: Color, small: Bool = false) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(k.uppercased()).font(T.mono(9.5, .medium)).tracking(0.7).foregroundStyle(T.mut).lineLimit(1).minimumScaleFactor(0.8)
            Text(v).font(T.mono(small ? 13 : 20, .medium)).foregroundStyle(col).lineLimit(1).minimumScaleFactor(0.7)
        }.frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 10)
    }

    private func evidenceSec(_ c: Company, _ roles: [RoleItem]) -> some View {
        var geo: [Elig: Int] = [.yes: 0, .maybe: 0, .no: 0]
        for r in roles { geo[store.badges(r.id, location: r.location, workplace: r.workplace).you, default: 0] += 1 }
        let score = Rules.evidenceScore(c)
        let asOfYear = Int(store.pulse?.asOf.prefix(4) ?? "") ?? 2026
        return Sec("Worldwide hiring evidence", right: { c.status == "source_verified_worldwide" ? Tag(kind: .seed) : Tag(kind: .unknown, text: "Unverified") }) {
            signal("Worldwide eligibility", value: "\(score)%", fraction: Double(score) / 100)
            signal("Evidence age", value: c.updated.map { String($0.prefix(4)) } ?? "n/a",
                   fraction: c.updated.flatMap { Int($0.prefix(4)) }.map { max(0.05, 1 - Double(asOfYear - $0) * 0.12) })
            HStack { Lbl("Geographic eligibility · \(roles.count) roles", small: true); Spacer(); Tag(kind: .unknown, text: "Text") }.padding(.top, 4)
            if roles.isEmpty && store.details[c.id] == nil && !store.rolesReady && c.tracked == "board" { RolesPending() }
            else if roles.isEmpty {
                Hint(c.tracked == "board" ? "No open roles to read right now." : "No role list: eligibility per role is unknown.")
            } else {
                GeometryReader { g in
                    HStack(spacing: 1) {
                        ForEach([Elig.yes, .maybe, .no], id: \.self) { k in
                            if geo[k]! > 0 { Rectangle().fill(k == .yes ? T.green : k == .maybe ? T.gold : T.red).frame(width: max(2, (g.size.width - 2) * CGFloat(geo[k]!) / CGFloat(roles.count))) }
                        }
                    }
                }.frame(height: 12)
                LazyVGrid(columns: [GridItem(.flexible()), GridItem(.flexible())], alignment: .leading, spacing: 6) {
                    legend(T.green, "Open to you", geo[.yes]!)
                    legend(T.gold, "Uncertain", geo[.maybe]!)
                    legend(T.red, "Elsewhere", geo[.no]!)
                }
            }
        }
    }
    private func legend(_ col: Color, _ t: String, _ n: Int) -> some View {
        HStack(spacing: 6) { Rectangle().fill(col).frame(width: 9, height: 9); Text(t).font(T.sans(12.5)).foregroundStyle(T.fg2); Spacer(); Text("\(n)").font(T.mono(12)).foregroundStyle(T.mut) }
    }
    private func signal(_ label: String, value: String, fraction: Double?) -> some View {
        HStack(spacing: 10) {
            Text(label).font(T.sans(13)).frame(width: 128, alignment: .leading)
            if let fraction { TrackBar(fraction: fraction, height: 6) }
            else { Rectangle().stroke(T.mut2, style: StrokeStyle(lineWidth: 1, dash: [3, 2])).frame(height: 1) }
            Text(value).font(T.mono(12, .medium)).frame(width: 44, alignment: .trailing)
        }.frame(minHeight: 28)
    }

    private func profileSec(_ c: Company) -> some View {
        let stack = store.mine.profile.stack, ov = store.overlap(c)
        return Sec("Company profile", right: { Tag(kind: .seed) }) {
            HStack(alignment: .top, spacing: 12) {
                VStack(alignment: .leading, spacing: 6) { Lbl("Size", small: true); Text(c.size).font(T.mono(13)); Pips(on: c.sizeIdx == 7 ? 0 : c.sizeIdx + 1, count: 7) }.frame(maxWidth: .infinity, alignment: .leading)
                VStack(alignment: .leading, spacing: 6) { Lbl("Remote model", small: true); Text(REMOTE[c.remote ?? ""] ?? "Not stated").font(T.sans(13.5)) }.frame(maxWidth: .infinity, alignment: .leading)
                VStack(alignment: .leading, spacing: 6) { Lbl("Your overlap", small: true); Text(stack.isEmpty ? "set stack" : c.tech.isEmpty ? "unknown" : "\(ov.count) of \(stack.count)").font(T.mono(13)); Pips(on: ov.count, count: 4) }.frame(maxWidth: .infinity, alignment: .leading)
            }
            Lbl("Technology", small: true).padding(.top, 2)
            if c.tech.isEmpty { Hint("Not collected for this company.") }
            else {
                FlowRow(spacing: 5) { ForEach(c.tech, id: \.self) { t in
                    let mine = stack.contains(t)
                    Text(t).font(T.mono(11.5, .medium)).foregroundStyle(mine ? T.blue : T.fg2).padding(.horizontal, 6).frame(height: 22)
                        .background(mine ? Color(hex: 0x15202D) : .clear).overlay(Rectangle().strokeBorder(mine ? T.blue2 : T.line2))
                        .accessibilityLabel(mine ? "\(t), in your stack" : t)
                } }
            }
        }
    }

    private func heatSec(_ c: Company) -> some View {
        let P = store.pulse!, tm = store.trackMonth, mt = c.monthTotals
        return Sec("Hiring · 12 months", right: { mt != nil ? Tag(kind: .real) : Tag(kind: .unknown, text: "No history") }) {
            HStack(spacing: 3) {
                ForEach(Array(P.months.enumerated()), id: \.offset) { i, ym in
                    VStack(spacing: 4) {
                        if let mt { Rectangle().fill(T.ramp[bucket(i < mt.count ? mt[i] : 0)]).opacity(ym < tm ? 0.7 : 1).frame(height: 30) } else { Hatch().frame(height: 30) }
                        Text(mt.map { "\(i < $0.count ? $0[i] : 0)" } ?? "·").font(T.mono(10)).foregroundStyle(T.mut).lineLimit(1).minimumScaleFactor(0.6)
                        Text(monInitial(ym)).font(T.mono(10)).foregroundStyle(ym == tm ? T.gold : T.fg2)
                    }.frame(maxWidth: .infinity)
                }
            }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(mt.map { m in P.months.enumerated().map { "\(monLabel($1)) \($0 < m.count ? m[$0] : 0)" }.joined(separator: ", ") } ?? "Months unknown")
            Hint(mt != nil ? "Roles posted each month. Before \(monLabel(tm)): only roles still open when tracking began." : "No readable job board, so months are unknown.")
        }
    }

    private func activitySec(_ c: Company, _ d: CompanyDetail?) -> some View {
        Sec(c.tracked == "board" ? "Recent activity · 30 days" : "Recent activity", right: { c.tracked == "board" ? Tag(kind: .real) : Tag(kind: .unknown, text: "No history") }) {
            if c.tracked != "board" {
                Text(c.tracked == "page" ? "No readable job board. The careers page is checked every night" + (c.page?.changedOn.map { "; it last changed \(fmtDay($0))" } ?? "") + "." : "Neither a job board nor a careers page could be reached.")
                    .font(T.sans(13)).foregroundStyle(T.fg2)
            } else if let daily = d?.daily, !daily.isEmpty {
                let mx = max(1, daily.map { max($0.opened, $0.closed) }.max() ?? 1), since = store.pulse?.trackingSince ?? ""
                HStack(spacing: 2) {
                    ForEach(daily, id: \.day) { x in
                        VStack(spacing: 0) {
                            VStack { Spacer(minLength: 0); Rectangle().fill(T.green).frame(height: CGFloat(x.opened) / CGFloat(mx) * 27) }.frame(height: 27)
                            Rectangle().fill(T.line2).frame(height: 1)
                            VStack { Rectangle().fill(T.red).frame(height: CGFloat(x.closed) / CGFloat(mx) * 27); Spacer(minLength: 0) }.frame(height: 27)
                        }.opacity(x.day < since ? 0.3 : 1).frame(maxWidth: .infinity)
                    }
                }
                HStack { Text(fmtDay(daily.first?.day)); Spacer(); Text("today") }.font(T.mono(10)).foregroundStyle(T.mut)
                if daily.allSatisfy({ $0.opened == 0 && $0.closed == 0 }) { Callout("No roles opened or closed since tracking began \(fmtDay(since)).") }
            } else {
                Text("Loading…").font(T.mono(12)).foregroundStyle(T.mut)
            }
        }
    }

    private func deptSec(_ c: Company) -> AnyView? {
        guard let depts = c.depts, let P = store.pulse else { return nil }
        let items = P.depts.enumerated().compactMap { k, d in k < depts.count && depts[k] > 0 ? (d, depts[k]) : nil }
        let tot = items.reduce(0) { $0 + $1.1 }
        guard tot > 0 else { return nil }
        return AnyView(Sec("Open roles by department", right: { Tag(kind: .real) }) {
            GeometryReader { g in
                HStack(spacing: 1) { ForEach(items, id: \.0.key) { d, n in Rectangle().fill(T.dept(d.key)).frame(width: max(2, (g.size.width - CGFloat(items.count - 1)) * CGFloat(n) / CGFloat(tot))) } }
            }.frame(height: 12)
            LazyVGrid(columns: [GridItem(.flexible()), GridItem(.flexible())], alignment: .leading, spacing: 6) {
                ForEach(items, id: \.0.key) { d, n in legend(T.dept(d.key), d.label, n) }
            }
        })
    }

    @ViewBuilder private func rolesSec(_ c: Company, _ d: CompanyDetail?, _ roles: [RoleItem]) -> some View {
        let cats = Dictionary(roles.flatMap(\.cats).map { ($0, 1) }, uniquingKeysWith: +)
        let isRemote: (RoleItem) -> Bool = { j in
            let loc = j.location ?? ""
            return j.workplace == "remote" || (j.workplace == nil && loc.range(of: #"\b(on-?site|in[- ]office|hybrid)\b"#, options: [.regularExpression, .caseInsensitive]) == nil)
                || loc.range(of: "remote|anywhere|worldwide|global", options: [.regularExpression, .caseInsensitive]) != nil
        }
        // Worldwide first: the Where filter, as in the web app (web/where.js).
        let remote = roles.filter(isRemote), remoteIds = Set(remote.map(\.id))
        let hidden = store.whereHidden(remote.map { (id: $0.id, location: $0.location, workplace: $0.workplace, limit: $0.limit) })
        let shown = roles.filter { (!remoteOnly || remoteIds.contains($0.id)) && (roleCat == "all" || $0.cats.contains(roleCat))
            && (!remoteIds.contains($0.id) || store.whereShows($0.id, location: $0.location, workplace: $0.workplace, limit: $0.limit)) }
        let office = roles.count - remote.count
        // Every open role in an office (#223): say so up front, not as an empty list.
        let allOffice = !roles.isEmpty && office == roles.count
        if !roles.isEmpty || c.tracked == "board" {
            Sec("Available jobs · \(shown.count)") {
                if cats.count > 1 && !allOffice {
                    Picker2(label: "Role type", value: $roleCat, options: [("all", "Every role type · \(roles.count)")] + Categories.all.filter { cats[$0.key] != nil }.map { ($0.key, "\($0.label) · \(cats[$0.key]!)") })
                }
                if allOffice { Hint("All \(roles.count.formatted()) open role\(roles.count == 1 ? " is" : "s are") in an office, on-site or hybrid, so none are listed: Borderless lists remote roles only. The Where filter cannot change that.") }
                if !remote.isEmpty {
                    WhereBar(hidden: hidden)
                    if let note = whereNote(hidden, store.mine.profile) { Hint(note) }
                }
                // Lazy: a row holds eight buttons, and drawing 25 of them held up opening the page (#235).
                LazyVStack(spacing: 0) {
                    ForEach(shown.prefix(lim)) { j in RoleRow(j: j, companyName: c.name) }
                }
                if shown.count > lim { moreButton("Show more · \(shown.count - lim) left") { lim += 50 } }
                if office > 0 && !allOffice { Hint("\(office) office or hybrid role\(office == 1 ? "" : "s") not listed: Borderless is remote-only.") }
                if let closed = d?.closed, !closed.isEmpty {
                    moreButton("\(showClosed ? "Hide" : "Show") closed in 30 days (\(closed.count))") { showClosed.toggle() }
                    if showClosed { ForEach(closed) { j in RoleRow(j: RoleItem(job: j), companyName: c.name) } }
                }
                if d == nil { Text("Loading posted dates and links…").font(T.mono(12)).foregroundStyle(T.mut) }
            }
        } else if c.tracked == "page" {
            Sec("Available jobs", right: { Tag(kind: .unknown, text: "Careers page") }) {
                if let pr = d?.page?.roles, !pr.isEmpty { ForEach(pr, id: \.self) { r in link(r.title, r.url ?? c.page?.url).padding(.vertical, 6) } }
                else { Text(d?.page?.none == true ? "The careers page says there are no openings right now." : "The roles on this page could not be read without AI. Open the careers page to see them.").font(T.sans(13)).foregroundStyle(T.fg2) }
            }
        }
    }
    private func moreButton(_ t: String, _ action: @escaping () -> Void) -> some View {
        Button(action: action) { Text(t).font(T.sans(13)).foregroundStyle(T.fg2).frame(maxWidth: .infinity).frame(height: 44).background(T.panel).overlay(Rectangle().strokeBorder(T.line2)) }.buttonStyle(.plain)
    }

    private func researchSec(_ c: Company, _ d: CompanyDetail?) -> some View {
        Sec("Research evidence") {
            if let b = c.basis { Text(b).font(T.sans(13)).foregroundStyle(T.fg2).fixedSize(horizontal: false, vertical: true) }
            if let ev = c.ev, ev.hasPrefix("http"), let u = URL(string: ev) { Link(destination: u) { Label("OPEN SOURCE", systemImage: "arrow.up.right").labelStyle(TrailingIcon()).font(T.mono(11, .medium)) }.foregroundStyle(T.blue) }
            if let q = c.quote, !q.isEmpty {
                HStack(spacing: 10) { Rectangle().fill(T.line2).frame(width: 1); Text("“\(q)”").font(T.sans(13)).foregroundStyle(T.mut) }.fixedSize(horizontal: false, vertical: true)
            }
            ForEach(c.flags, id: \.self) { f in HStack(alignment: .top, spacing: 8) { Text("▲"); Text(FLAGS[f] ?? f) }.font(T.sans(12.5)).foregroundStyle(T.gold) }
            if let boards = d?.boards, !boards.isEmpty {
                Lbl("Read nightly from", small: true).padding(.top, 4)
                ForEach(boards, id: \.token) { b in
                    HStack { Text("\(b.platform.capitalized) · ").font(T.sans(12.5)) + Text(b.token).font(T.mono(12.5)); Spacer(); Text(b.status == "ok" ? "\(b.jobCount ?? 0) jobs" : b.status).font(T.mono(12)).foregroundStyle(T.mut) }
                        .padding(.vertical, 4)
                }
            }
            Lbl("Private note", small: true).padding(.top, 6)
            TextField("", text: Binding(get: { store.mine.notes[c.id] ?? "" }, set: { store.mine.notes[c.id] = $0.isEmpty ? nil : $0 }),
                      prompt: Text("Who you know there, when to check back").foregroundStyle(T.mut), axis: .vertical)
                .lineLimit(2...6).font(T.sans(16)).padding(8).background(T.panel).overlay(Rectangle().strokeBorder(T.line2))
        }
    }
}

/// One role on a profile: from the company detail (with link and posted date), or from the nightly open list.
struct RoleItem: Identifiable {
    let id: Int, title: String, url: String?, location: String?, workplace: String?, posted: String?, approx: Bool, state: String, closedOn: String?, cats: [String], limit: String?
    init(job j: Job) { id = j.id; title = j.title; url = j.url; location = j.location; workplace = j.workplace; posted = j.posted; approx = j.postedApprox ?? false; state = j.state ?? "open"; closedOn = j.closedOn; cats = j.cats ?? []; limit = j.limit }
    init(posting p: Posting) { id = p.id; title = p.title; url = nil; location = p.location; workplace = p.workplace; posted = nil; approx = false; state = "open"; closedOn = nil; cats = p.cats.map { Categories.all[$0].key }; limit = p.limit }
}

struct RoleRow: View {
    @Environment(AppStore.self) private var store
    let j: RoleItem
    var companyName = ""
    var body: some View {
        VStack(alignment: .leading, spacing: 5) {
            if let u = j.url, u.hasPrefix("http"), let url = URL(string: u) {
                Link(destination: url) { (Text(j.title) + Text(" ↗").foregroundStyle(T.mut)).font(T.sans(14, .semibold)).foregroundStyle(T.blue).multilineTextAlignment(.leading) }
            } else { Text(j.title).font(T.sans(14, .semibold)) }
            FlowRow(spacing: 6) {
                Text(j.location ?? "Location not given").font(T.sans(12)).foregroundStyle(T.mut)
                if let p = j.posted { Text("· " + (j.approx ? "~" : "") + fmtDay(p)).font(T.mono(12)).foregroundStyle(T.mut) }
                if j.state != "open" {
                    Text(j.state == "closed" ? "CLOSED \(fmtDay(j.closedOn))" : j.state.uppercased()).font(T.mono(10, .medium))
                        .foregroundStyle(j.state == "closed" ? T.red2 : j.state == "new" ? T.green2 : T.gold).padding(.horizontal, 4)
                        .overlay(Rectangle().strokeBorder(j.state == "closed" ? T.redLine : j.state == "new" ? T.greenLine : T.goldLine))
                }
            }
            EligRow(b: store.badges(j.id, location: j.location, workplace: j.workplace), verify: false)
            if j.state != "closed" {
                JobActions(id: j.id, title: j.title, company: companyName, url: j.url).padding(.top, 2)
            }
        }
        .padding(.vertical, 11)
        .overlay(alignment: .bottom) { Rectangle().fill(T.line3).frame(height: 1) }
    }
}

struct TrailingIcon: LabelStyle {
    func makeBody(configuration: Configuration) -> some View {
        HStack(spacing: 3) { configuration.title; configuration.icon.font(.system(size: 10, weight: .semibold)) }
    }
}
