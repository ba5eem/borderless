import SwiftUI

// MARK: labels and tags

struct Lbl: View {
    let text: String
    var small = false
    init(_ text: String, small: Bool = false) { self.text = text; self.small = small }
    var body: some View {
        Text(text.uppercased()).font(T.mono(small ? 10.5 : 11, .medium)).tracking(0.9).foregroundStyle(small ? T.mut : T.fg2).lineLimit(2)
    }
}

enum TagKind { case real, seed, unknown, sample }
struct Tag: View {
    let kind: TagKind
    var text: String? = nil
    var body: some View {
        let (t, c, dashed): (String, Color, Bool) = {
            switch kind {
            case .real: return ("Real", T.blue, false)
            case .seed: return ("Unverified", T.gold, false)
            case .unknown: return ("Unknown", T.mut, true)
            case .sample: return ("Sample", Color(hex: 0xF2B8A0), false)
            }
        }()
        Text((text ?? t).uppercased()).font(T.mono(9.5, .medium)).tracking(0.7).foregroundStyle(c).lineLimit(1).fixedSize()
            .padding(.horizontal, 5).padding(.vertical, 3)
            .overlay(Rectangle().strokeBorder(kind == .real ? T.blue2 : kind == .seed ? T.goldLine : c.opacity(0.6), style: StrokeStyle(lineWidth: 1, dash: dashed ? [3, 2] : [])))
    }
}

/// Filled = source-verified (brighter for high and medium confidence), hollow = unproven, orange = region-restricted.
struct Glyph: View {
    let c: Company
    var body: some View {
        let reg = c.status == "likely_region_restricted", src = c.status == "source_verified_worldwide"
        Circle().fill(reg ? T.orange : src ? (c.conf == "high" || c.conf == "medium" ? T.blue : T.blue2) : .clear)
            .overlay(Circle().strokeBorder(reg ? T.orange : src ? T.blue : T.mut2, lineWidth: 1.5))
            .frame(width: 9, height: 9)
            .accessibilityLabel(statusLabel(c.status))
    }
}
/// The sprout that follows a startup's name (web/startup.ts); nothing for the others.
struct StartupMark: View {
    let c: Company
    var body: some View {
        if let s = c.startup { Image(systemName: "leaf.fill").font(.system(size: 10)).foregroundStyle(T.green2).accessibilityLabel(s.text) }
    }
}
func statusLabel(_ s: String) -> String {
    switch s {
    case "source_verified_worldwide": return "Says it hires worldwide"
    case "likely_region_restricted": return "Hires in some regions only"
    default: return "Worldwide hiring not confirmed"
    }
}
func statusTiny(_ s: String) -> String {
    switch s { case "source_verified_worldwide": return "Sourced"; case "likely_region_restricted": return "Regional"; default: return "Unproven" }
}

struct TrackBar: View {
    let fraction: Double
    var dim = false
    var height: CGFloat = 10
    var body: some View {
        GeometryReader { g in
            ZStack(alignment: .leading) {
                Rectangle().fill(T.track)
                Rectangle().fill(dim ? T.blue2 : T.blue).frame(width: g.size.width * max(0, min(1, fraction)))
            }
        }.frame(height: height)
    }
}

struct Pips: View {
    let on: Int, count: Int
    var body: some View {
        HStack(spacing: 2) { ForEach(0..<count, id: \.self) { i in Rectangle().fill(i < on ? T.fg2 : T.line).frame(width: 7, height: 7) } }
    }
}

/// In place of roles that are still loading, or could not be loaded (#236).
struct RolesPending: View {
    @Environment(AppStore.self) private var store
    var body: some View {
        if let err = store.rolesError {
            VStack(alignment: .leading, spacing: 8) {
                Text("Could not load the open roles. \(err)").font(T.sans(13)).foregroundStyle(T.fg2)
                Button("Try again") { Task { await store.load() } }.font(T.sans(14, .medium)).foregroundStyle(T.blue)
            }
        } else {
            HStack(spacing: 8) { ProgressView().tint(T.blue); Text("Loading roles…").font(T.mono(12)).foregroundStyle(T.mut) }
        }
    }
}

/// In place of a company's detail: still loading, or not loaded and a way to try again (#384).
struct DetailPending: View {
    @Environment(AppStore.self) private var store
    let ids: [String]
    var what = "this company’s details"
    var body: some View {
        if ids.contains(where: store.detailFailed.contains) {
            VStack(alignment: .leading, spacing: 8) {
                Text("Could not load \(what).").font(T.sans(13)).foregroundStyle(T.fg2)
                Button("Try again") { Task { await store.details(ids) } }.font(T.sans(14, .medium)).foregroundStyle(T.blue)
            }
        } else { Text("Loading…").font(T.mono(12)).foregroundStyle(T.mut) }
    }
}

// MARK: section

struct Sec<Right: View, Content: View>: View {
    let title: String
    @ViewBuilder var right: Right
    @ViewBuilder var content: Content
    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(alignment: .center, spacing: 8) { Lbl(title); Spacer(minLength: 8); right }
            content
        }
        .padding(.horizontal, T.pad).padding(.vertical, 16)
        .frame(maxWidth: .infinity, alignment: .leading)
        .overlay(alignment: .bottom) { Rectangle().fill(T.line).frame(height: 1) }
    }
}
extension Sec where Right == EmptyView {
    init(_ title: String, @ViewBuilder content: () -> Content) { self.title = title; self.right = EmptyView(); self.content = content() }
}
extension Sec {
    init(_ title: String, @ViewBuilder right: () -> Right, @ViewBuilder content: () -> Content) { self.title = title; self.right = right(); self.content = content() }
}

struct Hint: View {
    let text: String
    init(_ text: String) { self.text = text }
    var body: some View { Text(text).font(T.mono(11.5)).foregroundStyle(T.mut).fixedSize(horizontal: false, vertical: true) }
}
struct Callout: View {
    let text: String
    init(_ text: String) { self.text = text }
    var body: some View {
        Text(text).font(T.sans(13)).foregroundStyle(T.fg2).fixedSize(horizontal: false, vertical: true)
            .padding(10).frame(maxWidth: .infinity, alignment: .leading)
            .overlay(Rectangle().strokeBorder(T.line2, style: StrokeStyle(lineWidth: 1, dash: [3, 2])))
    }
}

// MARK: chips

struct Chip: View {
    let text: String
    var count: Int? = nil
    var on: Bool
    var small = false
    var lead: AnyView? = nil
    let action: () -> Void
    var body: some View {
        Button(action: action) {
            HStack(spacing: 6) {
                if let lead { lead }
                Text(text).font(T.sans(small ? 12.5 : 13.5, on ? .semibold : .regular)).lineLimit(1).fixedSize()
                if let count { Text(num(count)).font(T.mono(11.5)).foregroundStyle(on ? Color(hex: 0x3A4654) : T.mut) }
            }
            .foregroundStyle(on ? T.bg : T.fg2)
            .padding(.horizontal, small ? 9 : 11).frame(height: small ? 32 : 36)
            .background(on ? T.fg : T.panel)
            .overlay(Rectangle().strokeBorder(on ? T.fg : T.line2, lineWidth: 1))
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(on ? .isSelected : [])
    }
}

// MARK: the Where filter (web/where.ts): one row of chips, the same choice on every screen

struct WhereBar: View {
    @Environment(AppStore.self) private var store
    /// Roles hidden by kind (AppStore.whereHidden), for the counts on the + chips.
    var hidden: [Reach: Int] = [:]
    var body: some View {
        let w = store.mine.profile.where
        // For a US citizen "US-only" and "your own countries" are one question, so one switch.
        let name = Seeker.homeName(store.mine.profile), us = Seeker.isUSCitizen(store.mine.profile), home = Rules.homeOn(store.mine.profile)
        let n: (Reach) -> Int? = { k in hidden[k].flatMap { $0 > 0 ? $0 : nil } }
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 6) {
                Chip(text: "Worldwide only", on: w.mode == "worldwide", small: true) { set { $0.mode = "worldwide" } }
                Chip(text: "Anywhere", on: w.mode == "anywhere", small: true) { set { $0.mode = "anywhere" } }
                if w.mode == "worldwide" {
                    if !us { Chip(text: "+ US-only", count: w.us ? nil : n(.us), on: w.us, small: true) { set { $0.us.toggle() } } }
                    Chip(text: name.map { "+ \($0)-only" } ?? "+ Your country", count: home ? nil : n(.home), on: home, small: true) { set { $0.home = !home; if us { $0.us = !home } } }
                    Chip(text: "+ Not stated", count: w.unstated ? nil : n(.unstated), on: w.unstated, small: true) { set { $0.unstated.toggle() } }
                }
            }.padding(.horizontal, T.pad)
        }
        .padding(.horizontal, -T.pad)
        .accessibilityElement(children: .contain)
        .accessibilityLabel("Where the role can be done from")
    }
    /// Saved with the profile, on this device; every screen reads it from there.
    private func set(_ f: (inout WhereFilter) -> Void) { var p = store.mine.profile; f(&p.where); store.mine.profile = p }
}

/// One line saying what the Where filter hid, or nil (web/where.ts whereNote).
func whereNote(_ hidden: [Reach: Int], _ profile: Profile) -> String? {
    guard profile.where.mode != "anywhere" else { return nil }
    let words: [(Reach, String)] = [(.us, "US-only"), (.home, "limited to your own countries"), (.elsewhere, "limited to other countries or regions"), (.unstated, "not saying where")]
    let parts = words.compactMap { k, t in (hidden[k] ?? 0) > 0 ? "\(num(hidden[k]!)) \(t)" : nil }
    guard !parts.isEmpty else { return nil }
    return "Worldwide only: \(num(hidden.values.reduce(0, +))) hidden (\(parts.joined(separator: ", ")))."
}

// MARK: shared company filters (search + collapsible panel + status chips)

struct FilterBlock: View {
    @Environment(AppStore.self) private var store
    @State private var open = false
    var chips = true
    var body: some View {
        @Bindable var store = store
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 8) {
                HStack(spacing: 8) {
                    Image(systemName: "magnifyingglass").foregroundStyle(T.mut)
                    TextField("", text: $store.filters.q, prompt: Text("Search \(store.companies.count) companies").foregroundStyle(T.mut))
                        .font(T.sans(16)).foregroundStyle(T.fg).textInputAutocapitalization(.never).autocorrectionDisabled().submitLabel(.search)
                    if !store.filters.q.isEmpty {
                        Button { store.filters.q = "" } label: { Image(systemName: "xmark.circle.fill").foregroundStyle(T.mut) }.accessibilityLabel("Clear search")
                    }
                }
                .padding(.horizontal, 12).frame(height: 44).background(T.panel).overlay(Rectangle().strokeBorder(T.line2))
                Button { withAnimation(.easeOut(duration: 0.2)) { open.toggle() } } label: {
                    HStack(spacing: 6) {
                        Image(systemName: "line.3.horizontal.decrease")
                        Text("Filters").font(T.sans(14))
                        if store.filters.panelCount > 0 { Text("\(store.filters.panelCount)").font(T.mono(11, .medium)).foregroundStyle(T.bg).padding(.horizontal, 4).background(T.blue) }
                    }
                    .foregroundStyle(open ? T.fg : T.fg2).padding(.horizontal, 12).frame(height: 44)
                    .background(open ? Color(hex: 0x17222E) : T.panel).overlay(Rectangle().strokeBorder(open ? T.blue2 : T.line2))
                }
                .buttonStyle(.plain).accessibilityValue(open ? "expanded" : "collapsed")
            }
            if open { FilterPanel().transition(.opacity.combined(with: .move(edge: .top))) }
            if chips { StatusChips() }
        }
    }
}

struct StatusChips: View {
    @Environment(AppStore.self) private var store
    var body: some View {
        let pool = store.pool, n = { (k: String) in pool.filter { $0.status == k }.count }
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 6) {
                Chip(text: "All", count: pool.count, on: store.filters.status == "all") { store.filters.status = "all" }
                ForEach(["source_verified_worldwide", "requires_verification", "likely_region_restricted"], id: \.self) { k in
                    Chip(text: statusTiny(k), count: n(k), on: store.filters.status == k,
                         lead: AnyView(Circle().fill(k == "source_verified_worldwide" ? T.blue2 : k == "likely_region_restricted" ? T.orange : .clear)
                            .overlay(Circle().strokeBorder(k == "source_verified_worldwide" ? T.blue : k == "likely_region_restricted" ? T.orange : T.mut2, lineWidth: 1.5)).frame(width: 9, height: 9))) {
                        store.filters.status = k
                    }
                }
            }
            .padding(.horizontal, T.pad)
        }
        .padding(.horizontal, -T.pad)
    }
}

struct FilterPanel: View {
    @Environment(AppStore.self) private var store
    var body: some View {
        @Bindable var store = store
        let techCount = Dictionary(store.companies.flatMap(\.tech).map { ($0, 1) }, uniquingKeysWith: +)
        let techs = techCount.keys.sorted { techCount[$0]! > techCount[$1]! }.prefix(16)
        let catCount = Dictionary(store.companies.flatMap { ($0.cats ?? [:]).keys }.map { ($0, 1) }, uniquingKeysWith: +)
        VStack(alignment: .leading, spacing: 10) {
            LazyVGrid(columns: [GridItem(.flexible(), spacing: 8), GridItem(.flexible())], spacing: 8) {
                Picker2(label: "Role type", value: $store.filters.cat, options: [("all", "Any role type")] + Categories.all.filter { catCount[$0.key] != nil }.map { ($0.key, "\($0.label) · \(catCount[$0.key]!)") })
                Picker2(label: "Stack", value: $store.filters.tech, options: [("all", "Any stack")] + techs.map { ($0, $0) })
                Picker2(label: "Company size", value: $store.filters.size, options: [("all", "Any size")] + Rules.sizes.map { ($0, $0) })
                Picker2(label: "Remote model", value: $store.filters.remote, options: [("all", "Any remote model"), ("remote", "Fully remote or remote-first"), ("remote_friendly", "Remote-friendly"), ("unknown", "Model not stated")])
            }
            FlowRow(spacing: 6) {
                Chip(text: "Startups", on: store.filters.startup, small: true) { store.filters.startup.toggle() }
                Chip(text: "US citizens abroad", on: store.filters.abroad, small: true) { store.filters.abroad.toggle() }
                Chip(text: "ATS warning", on: store.filters.warn, small: true) { store.filters.warn.toggle() }
            }
            HStack(spacing: 6) {
                Chip(text: "Hiring now", on: store.filters.hiring, small: true) { store.filters.hiring.toggle() }
                Chip(text: "★ Watchlist", on: store.filters.watch, small: true) { store.filters.watch.toggle() }
                Spacer(minLength: 0)
                Button("Clear") { let s = store.filters.sort; store.filters = Filters(); store.filters.sort = s }
                    .font(T.sans(13)).foregroundStyle(store.filters.activeCount > 0 ? T.blue : T.mut2).disabled(store.filters.activeCount == 0)
            }
        }
    }
}

struct Picker2: View {
    let label: String
    @Binding var value: String
    let options: [(String, String)]
    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(label.uppercased()).font(T.mono(10, .medium)).tracking(0.8).foregroundStyle(T.mut)
            Menu {
                Picker(label, selection: $value) { ForEach(options, id: \.0) { Text($0.1).tag($0.0) } }
            } label: {
                HStack {
                    Text(options.first { $0.0 == value }?.1 ?? value).font(T.sans(14)).foregroundStyle(T.fg).lineLimit(1)
                    Spacer(minLength: 4)
                    Image(systemName: "chevron.up.chevron.down").font(.system(size: 10)).foregroundStyle(T.mut)
                }
                .padding(.horizontal, 9).frame(height: 40).background(T.panel).overlay(Rectangle().strokeBorder(T.line2))
            }
        }
    }
}

/// "41 of 461 · Unproven · Hiring now" when filters narrow the list.
struct FilterNote: View {
    @Environment(AppStore.self) private var store
    var body: some View {
        let f = store.filters
        if f.activeCount > 0 {
            let all: [String?] = [f.q.isEmpty ? nil : "“\(f.q)”", f.status == "all" ? nil : statusTiny(f.status), f.cat == "all" ? nil : Categories.label[f.cat],
                         f.tech == "all" ? nil : f.tech, f.size == "all" ? nil : "\(f.size) staff", f.remote == "all" ? nil : f.remote.replacingOccurrences(of: "_", with: " "),
                         f.watch ? "Watchlist" : nil, f.warn ? "ATS warning" : nil, !f.hiring ? "also with nothing open" : nil, f.abroad ? "US citizens abroad" : nil, f.startup ? "Startups" : nil]
            let parts = all.compactMap { $0 }
            HStack(spacing: 8) {
                (Text("\(store.filtered.count) of \(store.companies.count)").bold() + Text(" · " + parts.joined(separator: " · ")))
                    .font(T.sans(12.5)).foregroundStyle(T.fg2).lineLimit(1)
                Spacer(minLength: 4)
                Button("Clear") { let s = store.filters.sort; store.filters = Filters(); store.filters.sort = s }.font(T.sans(13)).foregroundStyle(T.blue)
            }
            .padding(.horizontal, T.pad).frame(minHeight: 36).background(Color(hex: 0x121B26))
            .overlay(alignment: .bottom) { Rectangle().fill(T.line).frame(height: 1) }
        }
    }
}

// MARK: eligibility badges

struct EBadge: View {
    let e: Elig
    let text: String
    var fromText = true
    var body: some View {
        let c: Color = e == .yes ? T.green2 : e == .maybe ? T.gold : T.red2
        let line: Color = e == .yes ? T.greenLine : e == .maybe ? T.goldLine : T.redLine
        Text((e == .yes ? "✓ " : e == .maybe ? "? " : "✕ ") + text).font(T.mono(11, .medium)).foregroundStyle(c).lineLimit(1)
            .padding(.horizontal, 7).frame(height: 24)
            .background(e == .maybe ? Color(hex: 0x1E1C14) : .clear)
            .overlay(Rectangle().strokeBorder(line, style: StrokeStyle(lineWidth: 1, dash: fromText ? [3, 2] : [])))
    }
}

struct EligRow: View {
    @Environment(AppStore.self) private var store
    let b: AppStore.Badges
    var verify = true
    var body: some View {
        let p = store.mine.profile
        let here = !p.livesIn.isEmpty ? p.livesIn : Seeker.citizenOf(p).first.map(Seeker.countryLabel) ?? "Your region"
        FlowRow(spacing: 6) {
            EBadge(e: b.ww, text: "Worldwide", fromText: b.label.fromText)
            EBadge(e: b.here, text: here.count > 12 ? String(here.prefix(2)).uppercased() : here, fromText: b.label.fromText)
            if b.you == .maybe && b.here == .no { EBadge(e: .maybe, text: "US-only", fromText: b.label.fromText) }
            if verify && b.label.scope == .unclear { EBadge(e: .maybe, text: "Verify before applying", fromText: b.label.fromText) }
        }
        .accessibilityElement(children: .combine)
    }
}

/// Wrapping horizontal layout for badges and pills.
struct FlowRow: Layout {
    var spacing: CGFloat = 6
    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let w = proposal.width ?? .infinity
        var x: CGFloat = 0, y: CGFloat = 0, row: CGFloat = 0, maxX: CGFloat = 0
        for s in subviews {
            let z = size(s, w)
            if x > 0 && x + z.width > w { y += row + spacing; x = 0; row = 0 }
            x += z.width + spacing; row = max(row, z.height); maxX = max(maxX, x - spacing)
        }
        return CGSize(width: min(maxX, w), height: y + row)
    }
    /// Ideal size, but a view wider than the row (a long location) wraps to the row's width.
    private func size(_ s: LayoutSubview, _ w: CGFloat) -> CGSize {
        let z = s.sizeThatFits(.unspecified)
        return z.width > w && w.isFinite ? s.sizeThatFits(ProposedViewSize(width: w, height: nil)) : z
    }
    func placeSubviews(in b: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        var x = b.minX, y = b.minY, row: CGFloat = 0
        for s in subviews {
            let z = size(s, b.width)
            if x > b.minX && x + z.width > b.maxX { y += row + spacing; x = b.minX; row = 0 }
            s.place(at: CGPoint(x: x, y: y), proposal: ProposedViewSize(z))
            x += z.width + spacing; row = max(row, z.height)
        }
    }
}

struct ActionButton: View {
    let title: String?
    var systemImage: String? = nil
    var on = false
    var tint: Color? = nil
    let action: () -> Void
    var body: some View {
        Button(action: action) { ActionLabel(title: title, systemImage: systemImage, on: on, tint: tint) }
            .buttonStyle(.plain)
    }
}

/// The look of an action button, also used as a Menu label.
struct ActionLabel: View {
    let title: String?
    var systemImage: String? = nil
    var on = false
    var tint: Color? = nil
    var body: some View {
        HStack(spacing: 6) {
            if let systemImage { Image(systemName: systemImage).font(.system(size: 13)) }
            if let title { Text(title).font(T.sans(13)).lineLimit(1) }
        }
        .foregroundStyle(on ? T.green2 : tint ?? T.fg2).padding(.horizontal, 10).frame(minWidth: 36, minHeight: 34)
        .background(T.panel).overlay(Rectangle().strokeBorder(on ? T.greenLine : tint?.opacity(0.6) ?? T.line2))
        .contentShape(Rectangle())
    }
}
