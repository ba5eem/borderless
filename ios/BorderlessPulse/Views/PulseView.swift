import SwiftUI

struct PulseView: View {
    @Environment(AppStore.self) private var store
    @State private var demWatch = false
    @State private var settings = false

    var body: some View {
        let L = store.filtered
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 0, pinnedViews: []) {
                header
                FilterNote()
                statusLine
                radar(L)
                demand(L)
                watch
                days(L)
                key
                Text("Free · No tracking · Open source").font(T.mono(11.5)).foregroundStyle(T.mut).padding(T.pad).padding(.bottom, 8)
            }
        }
        .background(T.bg)
        .toolbar(.hidden, for: .navigationBar)
        .sheet(isPresented: $settings) { SettingsView() }
    }

    private var header: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                (Text("BORDERLESS ").foregroundStyle(T.fg) + Text("PULSE").foregroundStyle(T.blue))
                    .font(.system(size: 22, weight: .bold).width(.condensed)).accessibilityAddTraits(.isHeader)
                Spacer()
                Button { settings = true } label: {
                    Image(systemName: "gearshape").frame(width: 40, height: 40).foregroundStyle(T.fg2).background(T.panel).overlay(Rectangle().strokeBorder(T.line2))
                }.accessibilityLabel("Settings and profile")
            }
            FilterBlock()
        }
        .padding(.horizontal, T.pad).padding(.top, 10).padding(.bottom, 12)
        .overlay(alignment: .bottom) { Rectangle().fill(T.line).frame(height: 1) }
    }

    private var statusLine: some View {
        HStack {
            Circle().fill(T.green).frame(width: 6, height: 6)
            Lbl("Market overview", small: true)
            Spacer()
            Text("\(fmtDay(store.pulse?.asOf).uppercased()) \(store.pulse?.asOf.prefix(4) ?? "") · NIGHTLY").font(T.mono(11)).foregroundStyle(T.mut)
        }
        .padding(.horizontal, T.pad).frame(height: 36)
        .overlay(alignment: .bottom) { Rectangle().fill(T.line).frame(height: 1) }
    }

    private func radar(_ L: [Company]) -> some View {
        let cand = store.rolesReady ? store.candidates(L) : []
        var yes = 0, maybe = 0, no = 0
        for p in cand { switch store.badges(p.id, location: p.location, workplace: p.workplace).you { case .yes: yes += 1; case .maybe: maybe += 1; case .no: no += 1 } }
        let openAt = L.reduce(0) { $0 + ($1.open ?? 0) }
        return Sec("Your opportunity radar", right: { Button("TITLE FILTERS") { settings = true }.font(T.mono(11, .medium)).foregroundStyle(T.blue) }) {
            VStack(alignment: .leading, spacing: 6) {
                if !store.rolesReady { RolesPending() } else { HStack(alignment: .firstTextBaseline, spacing: 8) {
                    Text(num(cand.count)).font(.system(size: 46, weight: .semibold).width(.condensed)).monospacedDigit()
                    Text("roles").font(T.sans(15, .medium)).foregroundStyle(T.blue)
                }
                Text("Pass your title filters · location not yet checked by Claude").font(T.sans(12.5)).foregroundStyle(T.mut)
                Text("\(num(openAt)) open → \(num(cand.count)) title match → 0 checked").font(T.mono(11)).foregroundStyle(T.mut).padding(.top, 4)
                FlowRow(spacing: 6) {
                    EBadge(e: .yes, text: "\(num(yes)) open to you")
                    EBadge(e: .maybe, text: "\(num(maybe)) verify")
                    EBadge(e: .no, text: "\(num(no)) elsewhere")
                }.padding(.top, 4) }
                HStack(spacing: 0) {
                    kpi("Companies", L.count == store.companies.count ? "\(L.count)" : "\(L.count)/\(store.companies.count)", T.fg) { store.discover(charts: false) }
                    Rectangle().fill(T.line).frame(width: 1)
                    kpi("Sourced", "\(L.filter { $0.status == "source_verified_worldwide" }.count)", T.blue) { store.filters.status = "source_verified_worldwide"; store.discover(charts: false) }
                    Rectangle().fill(T.line).frame(width: 1)
                    kpi("Watching", "\(store.mine.watch.count)", T.fg) { store.go(.watchlist) }
                }
                .padding(.top, 14).overlay(alignment: .top) { Rectangle().fill(T.line).frame(height: 1) }
            }
        }
    }
    private func kpi(_ k: String, _ v: String, _ c: Color, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            VStack(alignment: .leading, spacing: 7) {
                Text(k.uppercased()).font(T.mono(10, .medium)).tracking(0.8).foregroundStyle(T.mut)
                Text(v).font(T.mono(24, .medium)).foregroundStyle(c).minimumScaleFactor(0.6).lineLimit(1)
            }
            .frame(maxWidth: .infinity, alignment: .leading).padding(.leading, 12).padding(.top, 12)
        }.buttonStyle(.plain)
    }

    private func demand(_ L: [Company]) -> some View {
        let P = store.pulse ?? .empty
        let rows = demWatch ? store.companies.filter { store.mine.watch.contains($0.id) } : L
        var agg = P.months.map { _ in P.depts.map { _ in 0 } }
        var boards = 0
        for c in rows { guard let m = c.months else { continue }; boards += 1; for (i, mm) in m.enumerated() where i < agg.count { for (k, n) in mm.enumerated() where k < P.depts.count { agg[i][k] += n } } }
        let tot = agg.map { $0.reduce(0, +) }, mx = max(1, tot.max() ?? 1), tm = store.trackMonth
        return Sec("Hiring · 12 months", right: {
            HStack(spacing: 6) {
                Chip(text: "Shown", on: !demWatch, small: true) { demWatch = false }
                Chip(text: "Watchlist", on: demWatch, small: true) { demWatch = true }
                Tag(kind: .real)
            }
        }) {
            VStack(alignment: .leading, spacing: 0) {
                HStack(alignment: .bottom, spacing: 4) {
                    ForEach(Array(P.months.enumerated()), id: \.offset) { i, ym in
                        VStack(spacing: 3) {
                            Spacer(minLength: 0)
                            Text(tot[i] == 0 ? "" : tot[i] >= 1000 ? String(format: "%.1fk", Double(tot[i]) / 1000) : "\(tot[i])")
                                .font(T.mono(9.5)).foregroundStyle(T.mut).lineLimit(1).minimumScaleFactor(0.7)
                            VStack(spacing: 0) {
                                ForEach(Array(P.depts.enumerated().reversed()), id: \.offset) { k, d in
                                    Rectangle().fill(T.dept(d.key)).frame(height: tot[i] == 0 ? 0 : CGFloat(agg[i][k]) / CGFloat(tot[i]) * barH(tot[i], mx))
                                }
                            }
                            .opacity(ym < tm ? 0.5 : 1)
                            Rectangle().fill(ym == tm ? T.gold : .clear).frame(height: 2)
                        }
                        .frame(maxWidth: .infinity)
                    }
                }
                .frame(height: 150)
                .accessibilityElement(children: .ignore)
                .accessibilityLabel("Roles posted per month: " + P.months.enumerated().map { "\(monLabel($1)) \(tot[$0])" }.joined(separator: ", "))
                HStack(spacing: 4) { ForEach(P.months, id: \.self) { ym in Text(monInitial(ym)).font(T.mono(10)).foregroundStyle(ym == tm ? T.gold : T.mut).frame(maxWidth: .infinity) } }.padding(.top, 6)
                FlowRow(spacing: 10) {
                    ForEach(P.depts, id: \.key) { d in HStack(spacing: 5) { Rectangle().fill(T.dept(d.key)).frame(width: 9, height: 9); Text(d.label).font(T.sans(12)).foregroundStyle(T.fg2) } }
                }.padding(.top, 12)
                Hint("\(boards) job boards. Faded months count only roles still open when tracking began (\(fmtDay(P.trackingSince))); gold marks tracking start.").padding(.top, 8)
            }
        }
    }
    private func barH(_ t: Int, _ mx: Int) -> CGFloat { CGFloat(t) / CGFloat(mx) * 118 }

    private var watch: some View {
        let rows = store.companies.filter { store.mine.watch.contains($0.id) }.sorted { ($0.open ?? -1) > ($1.open ?? -1) }.prefix(6)
        let mx = max(1, rows.map { $0.open ?? 0 }.max() ?? 1)
        return Sec("Watchlist · open roles", right: {
            Button { store.go(.watchlist) } label: { HStack(spacing: 3) { Text("VIEW ALL"); Image(systemName: "chevron.right") }.font(T.mono(11, .medium)).foregroundStyle(T.blue) }
        }) {
            if rows.isEmpty { Hint("Star a company to follow it here.") }
            VStack(spacing: 0) {
                ForEach(Array(rows)) { c in
                    Button { store.open(c.id) } label: {
                        HStack(spacing: 10) {
                            HStack(spacing: 8) { Glyph(c: c); Text(c.name).font(T.sans(14)).lineLimit(1); StartupMark(c: c) }.frame(maxWidth: .infinity, alignment: .leading).layoutPriority(1)
                            TrackBar(fraction: Double(c.open ?? 0) / Double(mx), dim: c.tracked == "page").frame(maxWidth: .infinity)
                            Text(c.open.map(String.init) ?? "?").font(T.mono(13)).foregroundStyle(c.open == nil ? T.mut : T.fg).frame(width: 38, alignment: .trailing)
                            Text((c.new7 ?? 0) > 0 ? "+\(c.new7!)" : "").font(T.mono(11.5)).foregroundStyle(T.green2).frame(width: 30, alignment: .trailing)
                        }
                        .frame(minHeight: 44).contentShape(Rectangle())
                    }
                    .buttonStyle(.plain).foregroundStyle(T.fg)
                    .accessibilityLabel("\(c.name), \(c.open.map { "\($0) open" } ?? "open roles unknown")")
                    Rectangle().fill(T.line3).frame(height: 1)
                }
            }
        }
    }

    private func days(_ L: [Company]) -> some View {
        let P = store.pulse ?? .empty
        var D = P.days.map { _ in (0, 0) }
        for c in L { c.daily?.enumerated().forEach { i, d in if i < D.count, d.count == 2 { D[i].0 += d[0]; D[i].1 += d[1] } } }
        let mx = max(1, D.map { max($0.0, $0.1) }.max() ?? 1)
        let nw = D.reduce(0) { $0 + $1.0 }, rm = D.reduce(0) { $0 + $1.1 }
        let since = P.trackingSince ?? ""
        return Sec("Daily changes · 14 days", right: { since > (P.days.first ?? "") ? AnyView(Tag(kind: .unknown, text: "Since \(fmtDay(since))")) : AnyView(Tag(kind: .real)) }) {
            VStack(alignment: .leading, spacing: 8) {
                HStack(spacing: 3) {
                    ForEach(Array(P.days.enumerated()), id: \.offset) { i, d in
                        VStack(spacing: 0) {
                            VStack { Spacer(minLength: 0); Rectangle().fill(T.green).frame(height: CGFloat(D[i].0) / CGFloat(mx) * 34) }.frame(height: 34)
                            Rectangle().fill(T.line2).frame(height: 1)
                            VStack { Rectangle().fill(T.red).frame(height: CGFloat(D[i].1) / CGFloat(mx) * 34); Spacer(minLength: 0) }.frame(height: 34)
                        }
                        .opacity(d < since ? 0.35 : 1).frame(maxWidth: .infinity)
                    }
                }
                .accessibilityElement(children: .ignore).accessibilityLabel("\(nw) new and \(rm) closed in 14 days")
                HStack { Text(fmtDay(P.days.first)); Spacer(); Text("today") }.font(T.mono(10)).foregroundStyle(T.mut)
                HStack(spacing: 18) { Text("▲ \(nw) new").foregroundStyle(T.green2); Text("▼ \(rm) closed").foregroundStyle(T.red2) }.font(T.mono(13, .medium))
                if since >= (P.days.dropLast().last ?? "") {
                    Callout("Tracking began \(fmtDay(since)). Roles open on the first scan are not counted as new, so changes appear from the next nightly scan.")
                }
            }
        }
    }

    private var key: some View {
        Sec("Reading the data") {
            VStack(alignment: .leading, spacing: 10) {
                keyRow(AnyView(Tag(kind: .real)), "Counted nightly from each company’s own job board.")
                keyRow(AnyView(Tag(kind: .seed)), "Listed from public evidence; not yet checked by hand.")
                keyRow(AnyView(Tag(kind: .unknown)), "No data. Shown as ? or a hatched cell, never guessed.")
                keyRow(AnyView(EBadge(e: .yes, text: "text")), "Dashed: read from the location text only. Solid: checked by Claude or the owner.")
            }
        }
    }
    private func keyRow(_ tag: AnyView, _ text: String) -> some View {
        HStack(alignment: .top, spacing: 10) {
            tag.frame(width: 120, alignment: .leading)
            Text(text).font(T.sans(12.5)).foregroundStyle(T.fg2).fixedSize(horizontal: false, vertical: true)
        }
    }
}
