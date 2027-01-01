import SwiftUI

struct MatrixView: View {
    @Environment(AppStore.self) private var store
    static let sorts = [("open", "Open roles"), ("new", "New, 30 days"), ("recent", "Posted, 3 months"), ("fit", "Stack fit"), ("updated", "Evidence date"), ("size", "Size"), ("name", "Name")]

    var body: some View {
        @Bindable var store = store
        let L = store.filtered
        let P = store.pulse ?? .empty, tm = store.trackMonth
        GeometryReader { geo in
            let nameW = max(92, (geo.size.width - 2 * T.pad) * 0.31)
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 0, pinnedViews: [.sectionHeaders]) {
                    VStack(alignment: .leading, spacing: 10) {
                        HStack(alignment: .firstTextBaseline) {
                            Text("MATRIX").font(.system(size: 15, weight: .semibold).width(.condensed)).tracking(0.9)
                            Text("\(L.count) companies").font(T.mono(12)).foregroundStyle(T.mut).accessibilityIdentifier("company-count")
                            Spacer()
                            Text("as of \(fmtDay(P.asOf))").font(T.mono(11)).foregroundStyle(T.mut)
                        }
                        FilterBlock()
                        Picker2(label: "Sort", value: $store.filters.sort, options: Self.sorts.map { ($0.0, "Sort: \($0.1)") })
                    }
                    .padding(.horizontal, T.pad).padding(.vertical, 12)
                    .overlay(alignment: .bottom) { Rectangle().fill(T.line).frame(height: 1) }
                    FilterNote()
                    Section {
                        ForEach(L) { c in MatrixRow(c: c, nameW: nameW, months: P.months, tm: tm) }
                        if L.isEmpty { Text("No companies match these filters.").font(T.sans(14)).foregroundStyle(T.mut).frame(maxWidth: .infinity).padding(28) }
                        if store.notHiring > 0 {
                            Button("Show \(num(store.notHiring)) more with nothing open") { store.filters.hiring = false }
                                .font(T.sans(13.5)).foregroundStyle(T.blue).frame(maxWidth: .infinity).frame(minHeight: 44)
                        }
                        legend(tm)
                    } header: {
                        HStack(spacing: 2) {
                            Text("COMPANY").tracking(0.6).frame(width: nameW, alignment: .leading)
                            ForEach(P.months, id: \.self) { ym in Text(monInitial(ym)).foregroundStyle(ym == tm ? T.gold : T.mut).frame(maxWidth: .infinity) }
                            Text("OPEN").tracking(0.6).frame(width: 40, alignment: .trailing)
                        }
                        .font(T.mono(10, .medium)).foregroundStyle(T.mut)
                        .padding(.horizontal, T.pad).frame(height: 30).background(T.panel)
                        .overlay(alignment: .bottom) { Rectangle().fill(T.line2).frame(height: 1) }
                        .accessibilityHidden(true)
                    }
                }
            }
        }
        .background(T.bg)
        .toolbar(.hidden, for: .navigationBar)
    }

    private func legend(_ tm: String) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 2) {
                Text("Roles posted per month ").font(T.mono(11)).foregroundStyle(T.mut)
                ForEach(0..<9, id: \.self) { i in Rectangle().fill(T.ramp[i]).frame(width: 12, height: 10) }
                Text(" 0 → 65+").font(T.mono(11)).foregroundStyle(T.mut)
            }
            HStack(spacing: 6) { Hatch().frame(width: 12, height: 10); Text("unknown: no readable job board").font(T.mono(11)).foregroundStyle(T.mut) }
            Hint("Grey count: read off a careers page, no history. ▲ ATS warning. Months before \(monLabel(tm)) count only roles still open when tracking began.")
        }
        .padding(T.pad)
    }
}

struct MatrixRow: View {
    @Environment(AppStore.self) private var store
    let c: Company, nameW: CGFloat, months: [String], tm: String
    var body: some View {
        Button { store.open(c.id) } label: {
            HStack(spacing: 2) {
                HStack(spacing: 6) {
                    Glyph(c: c)
                    Text(c.name).font(T.sans(13)).lineLimit(1).truncationMode(.tail)
                    StartupMark(c: c)
                    if store.mine.watch.contains(c.id) { Text("★").font(.system(size: 10)).foregroundStyle(T.gold) }
                    if c.atsWarning { Text("▲").font(.system(size: 8)).foregroundStyle(T.gold) }
                }
                .frame(width: nameW, alignment: .leading)
                MonthCells(totals: c.monthTotals, months: months, tm: tm).frame(height: 20)
                Text(c.open.map(String.init) ?? "?").font(T.mono(12.5, .medium))
                    .foregroundStyle(c.open == nil ? T.mut2 : c.tracked == "page" ? T.fg2 : T.fg)
                    .frame(width: 40, alignment: .trailing)
            }
            .padding(.horizontal, T.pad).frame(height: 38).contentShape(Rectangle())
        }
        .buttonStyle(RowPress())
        .foregroundStyle(T.fg)
        .overlay(alignment: .bottom) { Rectangle().fill(T.line3).frame(height: 1) }
        .accessibilityLabel("\(c.name), \(statusLabel(c.status)), \(c.startup == nil ? "" : "startup, ")\(c.open.map { "\($0) open" } ?? "open roles unknown")")
    }
}

/// A row's twelve months in one drawing: a view for each made 200 of them on the first screen (#236).
struct MonthCells: View {
    let totals: [Int]?, months: [String], tm: String
    var body: some View {
        Canvas { ctx, size in
            let gap: CGFloat = 2, w = (size.width - gap * CGFloat(months.count - 1)) / CGFloat(max(1, months.count))
            for (i, ym) in months.enumerated() {
                let cell = CGRect(x: CGFloat(i) * (w + gap), y: 0, width: w, height: size.height)
                if let totals {
                    ctx.fill(Path(cell), with: .color(T.ramp[bucket(i < totals.count ? totals[i] : 0)].opacity(ym < tm ? 0.7 : 1)))
                } else {
                    var part = ctx
                    part.clip(to: Path(cell))
                    part.stroke(Hatch.lines(in: cell), with: .color(T.line), lineWidth: 1)
                }
            }
        }
    }
}

/// The hatched "unknown" cell (web/app.css .hc.unk).
struct Hatch: View {
    static func lines(in r: CGRect) -> Path {
        var p = Path()
        var x = r.minX - r.height
        while x < r.maxX { p.move(to: CGPoint(x: x, y: r.maxY)); p.addLine(to: CGPoint(x: x + r.height, y: r.minY)); x += 4 }
        return p
    }
    var body: some View {
        Canvas { ctx, size in ctx.stroke(Self.lines(in: CGRect(origin: .zero, size: size)), with: .color(T.line), lineWidth: 1) }
        .clipped()
    }
}

struct RowPress: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label.background(configuration.isPressed ? Color(hex: 0x17212C) : .clear)
    }
}
