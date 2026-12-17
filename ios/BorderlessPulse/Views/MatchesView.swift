import SwiftUI

struct MatchesView: View {
    @Environment(AppStore.self) private var store
    @State private var elig = "ok"          // ok = open or uncertain, yes, maybe, all
    @State private var sort = "best"
    @State private var newOnly = false
    @State private var hideApplied = false
    @State private var showHidden = false
    @State private var settings = false
    @State private var posting: Posting?

    struct Row: Identifiable { let p: Posting; let b: AppStore.Badges; var id: Int { p.id } }

    var body: some View {
        let cand = store.candidates(store.filtered)
        let all = cand.map { Row(p: $0, b: store.badges($0.id, location: $0.location, workplace: $0.workplace)) }
        let yes = all.filter { $0.b.you == .yes }.count, maybe = all.filter { $0.b.you == .maybe }.count
        let since = store.pulse?.trackingSince ?? ""
        let rows = all.filter { r in
            switch elig { case "yes": if r.b.you != .yes { return false }; case "maybe": if r.b.you != .maybe { return false }; case "all": break; default: if r.b.you == .no { return false } }
            if hideApplied && store.mine.applied.contains(r.p.id) { return false }
            if !showHidden && store.mine.hidden.contains(r.p.id) { return false }
            if newOnly && !(r.p.firstSeen > since) { return false }
            return true
        }.sorted(by: order)
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 0) {
                VStack(alignment: .leading, spacing: 8) {
                    HStack {
                        Text("MATCHES").font(.system(size: 15, weight: .semibold).width(.condensed)).tracking(0.9)
                        Spacer()
                        if store.filters.activeCount > 0 {
                            Button("\(store.filters.activeCount) COMPANY FILTER\(store.filters.activeCount == 1 ? "" : "S")") { store.go(.pulse) }.font(T.mono(11, .medium)).foregroundStyle(T.blue)
                        }
                        Button { settings = true } label: { Image(systemName: "gearshape").frame(width: 40, height: 40).foregroundStyle(T.fg2).background(T.panel).overlay(Rectangle().strokeBorder(T.line2)) }
                            .accessibilityLabel("Profile and title filters")
                    }
                    HStack(alignment: .firstTextBaseline, spacing: 8) {
                        Text(num(rows.count)).font(.system(size: 36, weight: .semibold).width(.condensed)).monospacedDigit()
                        Text("matching roles").font(T.sans(15, .medium)).foregroundStyle(T.blue)
                    }
                    Text("\(num(cand.count)) title match → \(num(cand.count - yes - maybe)) elsewhere → 0 checked by Claude").font(T.mono(11)).foregroundStyle(T.mut)
                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(spacing: 6) {
                            Chip(text: "Open or uncertain", count: yes + maybe, on: elig == "ok", small: true) { elig = "ok" }
                            Chip(text: "Open to you", count: yes, on: elig == "yes", small: true) { elig = "yes" }
                            Chip(text: "Uncertain", count: maybe, on: elig == "maybe", small: true) { elig = "maybe" }
                            Chip(text: "All", count: cand.count, on: elig == "all", small: true) { elig = "all" }
                        }.padding(.horizontal, T.pad)
                    }.padding(.horizontal, -T.pad)
                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(spacing: 6) {
                            Menu {
                                Picker("Sort", selection: $sort) { Text("Best match").tag("best"); Text("Newest").tag("new"); Text("Company").tag("company") }
                            } label: {
                                HStack(spacing: 4) { Text(sort == "best" ? "Best match" : sort == "new" ? "Newest" : "Company"); Image(systemName: "chevron.down").font(.system(size: 10)) }
                                    .font(T.sans(12.5)).foregroundStyle(T.fg2).padding(.horizontal, 9).frame(height: 32).background(T.panel).overlay(Rectangle().strokeBorder(T.line2))
                            }
                            Chip(text: "New", on: newOnly, small: true) { newOnly.toggle() }
                            Chip(text: "Hide applied", on: hideApplied, small: true) { hideApplied.toggle() }
                            Chip(text: "Show hidden", on: showHidden, small: true) { showHidden.toggle() }
                        }.padding(.horizontal, T.pad)
                    }.padding(.horizontal, -T.pad)
                }
                .padding(.horizontal, T.pad).padding(.vertical, 12)
                .overlay(alignment: .bottom) { Rectangle().fill(T.line).frame(height: 1) }

                ForEach(rows) { r in JobCard(p: r.p, b: r.b) { posting = r.p } }
                if rows.isEmpty {
                    Text(cand.isEmpty ? "No roles pass your title filters at the companies shown." : "No roles match these toggles.")
                        .font(T.sans(14)).foregroundStyle(T.mut).frame(maxWidth: .infinity).padding(28)
                }
                Hint("Dashed badges come from the location text only. With your Claude key, each posting’s full text is checked and scored against your profile.").padding(T.pad)
            }
        }
        .background(T.bg)
        .toolbar(.hidden, for: .navigationBar)
        .sheet(isPresented: $settings) { SettingsView() }
        .sheet(item: $posting) { p in PostingSheet(p: p).presentationDetents([.medium, .large]) }
    }

    private func order(_ a: Row, _ b: Row) -> Bool {
        let rank: [Elig: Int] = [.yes: 0, .maybe: 1, .no: 2]
        switch sort {
        case "new": return a.p.firstSeen != b.p.firstSeen ? a.p.firstSeen > b.p.firstSeen : a.p.id > b.p.id
        case "company": return (store.byId[a.p.companies[0]]?.name ?? "") < (store.byId[b.p.companies[0]]?.name ?? "")
        default: return rank[a.b.you]! != rank[b.b.you]! ? rank[a.b.you]! < rank[b.b.you]! : a.p.firstSeen != b.p.firstSeen ? a.p.firstSeen > b.p.firstSeen : a.p.id > b.p.id
        }
    }
}

struct JobCard: View {
    @Environment(AppStore.self) private var store
    let p: Posting
    let b: AppStore.Badges
    let read: () -> Void
    var body: some View {
        let ap = store.mine.applied.contains(p.id), hid = store.mine.hidden.contains(p.id)
        let c = store.byId[p.companies[0]]
        let type = p.title.range(of: #"\bcontract(or)?\b"#, options: [.regularExpression, .caseInsensitive]) != nil ? "Contract"
            : p.title.range(of: #"\bpart[- ]time\b"#, options: [.regularExpression, .caseInsensitive]) != nil ? "Part-time" : nil
        VStack(alignment: .leading, spacing: 6) {
            HStack(alignment: .top, spacing: 12) {
                VStack(alignment: .leading, spacing: 4) {
                    Button { store.open(p.companies[0]) } label: {
                        HStack(spacing: 6) { if let c { Glyph(c: c) }; Text(p.companies.compactMap { store.byId[$0]?.name }.joined(separator: " / ")).font(T.mono(11.5, .medium)).foregroundStyle(T.fg2).lineLimit(1) }
                            .frame(minHeight: 24)
                    }.buttonStyle(.plain)
                    Button(action: read) { Text(p.title).font(T.sans(15, .semibold)).foregroundStyle(T.fg).multilineTextAlignment(.leading) }.buttonStyle(.plain)
                }
                Spacer(minLength: 0)
                Text("—").font(T.mono(12)).foregroundStyle(T.mut).frame(width: 46, height: 46)
                    .overlay(Rectangle().strokeBorder(T.line2, style: StrokeStyle(lineWidth: 1, dash: [3, 2])))
                    .accessibilityLabel("Not scored yet")
            }
            FlowRow(spacing: 6) {
                ForEach(p.cats.prefix(2), id: \.self) { i in Pill(Categories.all[i].label) }
                Pill(type ?? "Type n/s")
                Text(p.location ?? "Location not given").font(T.sans(12)).foregroundStyle(T.mut)
                Text("· " + fmtDay(p.firstSeen)).font(T.mono(12)).foregroundStyle(T.mut)
            }
            EligRow(b: b).padding(.top, 2)
            HStack(spacing: 6) {
                ActionButton(title: "Read", systemImage: "doc.text", action: read)
                ActionButton(title: "Éleve") {}
                Spacer()
                ActionButton(title: ap ? "Applied" : "Mark applied", systemImage: "checkmark", on: ap) { if ap { store.mine.applied.remove(p.id) } else { store.mine.applied.insert(p.id) } }
                ActionButton(title: nil, systemImage: hid ? "eye" : "eye.slash") { if hid { store.mine.hidden.remove(p.id) } else { store.mine.hidden.insert(p.id) } }
                    .accessibilityLabel(hid ? "Unhide" : "Hide")
            }
            .padding(.top, 4)
        }
        .padding(.horizontal, T.pad).padding(.vertical, 12)
        .background(ap ? Color(hex: 0x121B22) : .clear).opacity(hid ? 0.55 : 1)
        .overlay(alignment: .bottom) { Rectangle().fill(T.line).frame(height: 1) }
    }
}

struct Pill: View {
    let text: String
    init(_ text: String) { self.text = text }
    var body: some View { Text(text).font(T.mono(10.5, .medium)).foregroundStyle(T.fg2).padding(.horizontal, 5).frame(height: 18).overlay(Rectangle().strokeBorder(T.line2)) }
}

struct PostingSheet: View {
    @Environment(AppStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL
    let p: Posting
    var body: some View {
        let j = store.details[p.companies[0]]?.open.first { $0.id == p.id }
        let b = store.badges(p.id, location: p.location, workplace: p.workplace)
        ScrollView {
            VStack(alignment: .leading, spacing: 10) {
                HStack { Lbl("Posting"); Spacer(); Button { dismiss() } label: { Image(systemName: "xmark").frame(width: 40, height: 40) }.accessibilityLabel("Close") }
                Text(p.companies.compactMap { store.byId[$0]?.name }.joined(separator: " / ")).font(T.mono(11.5, .medium)).foregroundStyle(T.fg2)
                Text(p.title).font(T.sans(18, .semibold))
                Text([p.location ?? "Location not given", j?.posted.map { "posted " + fmtDay($0) }, "seen " + fmtDay(p.firstSeen)].compactMap { $0 }.joined(separator: " · ")).font(T.sans(12.5)).foregroundStyle(T.mut)
                EligRow(b: b)
                Text("Where this role can be done from has not been checked. The badges come from the location line only; the full posting often narrows it (time zones, payroll countries).")
                    .font(T.sans(13)).foregroundStyle(T.fg2).padding(.top, 6)
                FlowRow(spacing: 6) {
                    if let u = j?.url, let url = URL(string: u) { ActionButton(title: "Apply on job board", systemImage: "arrow.up.right") { openURL(url) } }
                    ActionButton(title: "Open in Éleve") {}
                    ActionButton(title: "Company profile") { dismiss(); store.open(p.companies[0]) }
                }.padding(.top, 8)
            }
            .padding(T.pad)
        }
        .background(T.panel)
        .task { await store.detail(p.companies[0]) }
    }
}
