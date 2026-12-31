import SwiftUI

struct WatchlistView: View {
    @Environment(AppStore.self) private var store

    var body: some View {
        let P = store.pulse ?? .empty
        let W = store.companies.filter { store.mine.watch.contains($0.id) }.sorted { ($0.open ?? -1) != ($1.open ?? -1) ? ($0.open ?? -1) > ($1.open ?? -1) : $0.name < $1.name }
        let mx = max(1, W.map { $0.open ?? 0 }.max() ?? 1)
        let today = W.map { $0.daily?.last ?? [0, 0] }
        let nToday = today.reduce(0) { $0 + ($1.first ?? 0) }, xToday = today.reduce(0) { $0 + ($1.last ?? 0) }
        let n7 = W.reduce(0) { $0 + ($1.new7 ?? 0) }, open = W.reduce(0) { $0 + ($1.open ?? 0) }
        let since = P.trackingSince ?? ""
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 0) {
                HStack(alignment: .firstTextBaseline) {
                    Text("WATCHLIST").font(.system(size: 15, weight: .semibold).width(.condensed)).tracking(0.9)
                    Text("\(W.count) companies").font(T.mono(12)).foregroundStyle(T.mut)
                    Spacer()
                    Text("digest · \(fmtDay(P.asOf))").font(T.mono(11)).foregroundStyle(T.mut)
                }
                .padding(.horizontal, T.pad).frame(height: 56)
                .overlay(alignment: .bottom) { Rectangle().fill(T.line).frame(height: 1) }

                Sec("Daily digest · \(fmtDay(P.asOf))", right: { Tag(kind: .real) }) {
                    HStack(spacing: 0) {
                        cell("Open now", num(open), T.fg)
                        Rectangle().fill(T.line).frame(width: 1)
                        cell("New today", "+\(nToday)", nToday > 0 ? T.green2 : T.mut)
                        Rectangle().fill(T.line).frame(width: 1)
                        cell("Closed today", "−\(xToday)", xToday > 0 ? T.red2 : T.mut)
                    }
                    .overlay(Rectangle().strokeBorder(T.line))
                    Hint("\(n7) new in the last 7 days across your watchlist." + (since >= (P.days.dropLast().last ?? "") ? " Tracking began \(fmtDay(since)): changes show from the next scan." : ""))
                }

                HStack { Lbl("Tracked companies"); Spacer(); Lbl("open · 7d · 30d closed", small: true) }.padding(.horizontal, T.pad).padding(.top, 16).padding(.bottom, 6)
                ForEach(W) { c in row(c, mx) }
                if W.isEmpty { Text("No companies yet. Open one from the Matrix and tap ★ Watch.").font(T.sans(14)).foregroundStyle(T.mut).frame(maxWidth: .infinity).padding(28) }
                Rectangle().fill(T.line).frame(height: 1)

                changes(W, since: since)
                Button { store.filters.watch = false; store.discover(charts: false) } label: {
                    Text("Add companies from the Matrix").font(T.sans(14)).foregroundStyle(T.fg2).frame(maxWidth: .infinity).frame(height: 44).background(T.panel).overlay(Rectangle().strokeBorder(T.line2))
                }.buttonStyle(.plain).padding(T.pad)
            }
        }
        .background(T.bg)
        .toolbar(.hidden, for: .navigationBar)
        .task(id: W.map(\.id)) { await store.details(W.map(\.id)) }
    }

    private func cell(_ k: String, _ v: String, _ c: Color) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(k.uppercased()).font(T.mono(10, .medium)).tracking(0.8).foregroundStyle(T.mut).lineLimit(1).minimumScaleFactor(0.8)
            Text(v).font(T.mono(22, .medium)).foregroundStyle(c)
        }.frame(maxWidth: .infinity, alignment: .leading).padding(10)
    }

    private func row(_ c: Company, _ mx: Int) -> some View {
        HStack(alignment: .top, spacing: 0) {
            Button { store.toggleWatch(c.id) } label: { Image(systemName: "star.fill").foregroundStyle(T.gold).frame(width: 44, height: 44) }
                .accessibilityLabel("Stop watching \(c.name)")
            Button { store.open(c.id) } label: {
                VStack(alignment: .leading, spacing: 6) {
                    HStack(spacing: 7) {
                        Glyph(c: c); Text(c.name).font(T.sans(14.5, .semibold)).lineLimit(1); StartupMark(c: c)
                        if c.atsWarning { Text("▲").font(.system(size: 9)).foregroundStyle(T.gold) }
                        Spacer(); Image(systemName: "chevron.right").font(.system(size: 12)).foregroundStyle(T.mut)
                    }
                    HStack(spacing: 10) {
                        TrackBar(fraction: Double(c.open ?? 0) / Double(mx), dim: c.tracked == "page")
                        HStack(spacing: 10) {
                            Text(c.open.map(String.init) ?? "?").foregroundStyle(T.fg)
                            Text(c.new7.map { "+\($0)" } ?? "–").foregroundStyle((c.new7 ?? 0) > 0 ? T.green2 : T.mut)
                            Text(c.closed30.map { "−\($0)" } ?? "–").foregroundStyle((c.closed30 ?? 0) > 0 ? T.red2 : T.mut)
                        }.font(T.mono(12, .medium)).fixedSize()
                    }
                    if c.tracked != "board" { Text(c.tracked == "page" ? "Careers page only: no history" : "No job board or careers page reached").font(T.sans(12)).foregroundStyle(T.mut) }
                }
                .padding(.vertical, 10).padding(.trailing, T.pad).contentShape(Rectangle())
            }
            .buttonStyle(.plain).foregroundStyle(T.fg)
        }
        .overlay(alignment: .bottom) { Rectangle().fill(T.line3).frame(height: 1) }
    }

    private func changes(_ W: [Company], since: String) -> some View {
        struct Item: Identifiable { let id: String; let c: Company; let j: Job; let day: String; let up: Bool }
        var feed: [Item] = []
        for c in W {
            guard let d = store.details[c.id] else { continue }
            for j in d.open where j.state == "new" || j.state == "reopened" { feed.append(Item(id: "u\(j.id)", c: c, j: j, day: j.firstSeen ?? "", up: true)) }
            for j in d.closed { feed.append(Item(id: "x\(j.id)", c: c, j: j, day: j.closedOn ?? "", up: false)) }
        }
        feed.sort { $0.day > $1.day }
        let pending = W.contains { store.details[$0.id] == nil && $0.tracked == "board" }
        return Sec("Recent hiring changes", right: { Tag(kind: .real) }) {
            if feed.isEmpty {
                Callout(pending ? "Loading…" : "No roles opened or closed at your companies since tracking began \(fmtDay(since)).")
            } else {
                VStack(spacing: 0) {
                    ForEach(feed.prefix(25)) { f in
                        HStack(alignment: .top, spacing: 8) {
                            Text(f.up ? "▲" : "▼").font(T.mono(12, .medium)).foregroundStyle(f.up ? T.green2 : T.red2).frame(width: 16)
                            VStack(alignment: .leading, spacing: 2) {
                                Text(f.j.title).font(T.sans(13))
                                Text("\(f.c.name) · \(f.j.location ?? "location n/s")").font(T.sans(12)).foregroundStyle(T.mut)
                            }
                            Spacer(minLength: 6)
                            Text(fmtDay(f.day)).font(T.mono(11)).foregroundStyle(T.mut)
                        }
                        .padding(.vertical, 9)
                        .overlay(alignment: .bottom) { Rectangle().fill(T.line3).frame(height: 1) }
                    }
                }
            }
        }
    }
}
