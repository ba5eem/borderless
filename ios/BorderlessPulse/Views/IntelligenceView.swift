import SwiftUI

/// Intelligence (#183): hiring trends across the employers shown, the role types they hire
/// for most and the skills that keep coming up, as in the web app's Intelligence area.
struct IntelligenceView: View {
    @Environment(AppStore.self) private var store

    var body: some View {
        let L = store.filtered
        let P = store.pulse ?? .empty
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 0) {
                HStack(alignment: .firstTextBaseline) {
                    Text("INTELLIGENCE").font(.system(size: 15, weight: .semibold).width(.condensed)).tracking(0.9)
                    Text("\(L.count) employers").font(T.mono(12)).foregroundStyle(T.mut)
                    Spacer()
                }
                .padding(.horizontal, T.pad).padding(.vertical, 12)
                .overlay(alignment: .bottom) { Rectangle().fill(T.line).frame(height: 1) }
                FilterNote()
                trend(L, P.months)
                bars("Role types · open roles", roleTypes(L))
                bars("Skills · employers using each", skills(L))
                Hint("From each employer’s own job board, read every hour. Filters on Discover apply here too.").padding(T.pad)
            }
        }
        .background(T.bg)
        .toolbar(.hidden, for: .navigationBar)
    }

    private func trend(_ L: [Company], _ months: [String]) -> some View {
        var tot = Array(repeating: 0, count: months.count)
        for c in L { for (i, n) in (c.monthTotals ?? []).enumerated() where i < tot.count { tot[i] += n } }
        let mx = max(1, tot.max() ?? 1)
        return Sec("Hiring trend · roles posted per month") {
            HStack(alignment: .bottom, spacing: 3) {
                ForEach(Array(months.enumerated()), id: \.offset) { i, ym in
                    VStack(spacing: 4) {
                        Rectangle().fill(i == months.count - 1 ? T.gold : T.blue).frame(height: max(2, CGFloat(tot[i]) / CGFloat(mx) * 90))
                        Text(monInitial(ym)).font(T.mono(10)).foregroundStyle(T.mut)
                    }
                    .frame(maxWidth: .infinity)
                    .accessibilityElement(children: .ignore)
                    .accessibilityLabel("\(monLabel(ym)): \(tot[i]) roles")
                }
            }
            .frame(height: 110, alignment: .bottom)
        }
    }

    private func roleTypes(_ L: [Company]) -> [(String, Int)] {
        var n: [String: Int] = [:]
        for c in L { for (k, v) in c.cats ?? [:] { n[k, default: 0] += v } }
        let label = Dictionary(uniqueKeysWithValues: Categories.all.map { ($0.key, $0.label) })
        return n.sorted { $0.value > $1.value }.prefix(10).map { (label[$0.key] ?? $0.key, $0.value) }
    }

    private func skills(_ L: [Company]) -> [(String, Int)] {
        var n: [String: Int] = [:]
        for c in L { for t in Set(c.tech) { n[t, default: 0] += 1 } }
        return n.sorted { $0.value != $1.value ? $0.value > $1.value : $0.key < $1.key }.prefix(12).map { ($0.key, $0.value) }
    }

    private func bars(_ title: String, _ rows: [(String, Int)]) -> some View {
        let mx = max(1, rows.map(\.1).max() ?? 1)
        return Sec(title) {
            if rows.isEmpty { Text("Nothing to show for these employers.").font(T.sans(13)).foregroundStyle(T.mut) }
            ForEach(rows, id: \.0) { name, v in
                HStack(spacing: 8) {
                    Text(name).font(T.sans(13)).lineLimit(1).frame(width: 130, alignment: .leading)
                    GeometryReader { g in Rectangle().fill(T.blue).frame(width: max(2, g.size.width * CGFloat(v) / CGFloat(mx))) }.frame(height: 8)
                    Text(num(v)).font(T.mono(11.5)).foregroundStyle(T.mut).frame(width: 44, alignment: .trailing)
                }
                .accessibilityElement(children: .combine)
            }
        }
    }
}
