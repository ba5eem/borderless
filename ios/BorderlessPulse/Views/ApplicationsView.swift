import SwiftUI

/// Applications (#183): roles you saved, are preparing and applied to, as in the web app.
/// Marks are kept on this phone only.
struct ApplicationsView: View {
    @Environment(AppStore.self) private var store

    var body: some View {
        let byId = Dictionary(store.postings.map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a })
        let applied = store.marks.applied
        let preparing = Set(store.marks.prep.keys).subtracting(applied)
        let saved = store.marks.saved.subtracting(applied).subtracting(preparing)
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 0) {
                HStack(alignment: .firstTextBaseline) {
                    Text("APPLICATIONS").font(.system(size: 15, weight: .semibold).width(.condensed)).tracking(0.9)
                    Text("\(applied.count) applied").font(T.mono(12)).foregroundStyle(T.mut)
                    Spacer()
                }
                .padding(.horizontal, T.pad).padding(.vertical, 12)
                .overlay(alignment: .bottom) { Rectangle().fill(T.line).frame(height: 1) }
                group("Saved", saved, byId, empty: "Press Save on a role to keep it here.")
                group("Preparing", preparing, byId, empty: "Press Prep on a role to time your application.")
                group("Applied", applied, byId, empty: "Press Mark applied once you have applied on the company’s site.")
                Hint("Saved on this phone only.").padding(T.pad)
            }
        }
        .background(T.bg)
        .toolbar(.hidden, for: .navigationBar)
    }

    private func group(_ title: String, _ ids: Set<Int>, _ byId: [Int: Posting], empty: String) -> some View {
        let rows = ids.sorted(by: >)
        return Sec("\(title) · \(rows.count)") {
            if rows.isEmpty { Text(empty).font(T.sans(13)).foregroundStyle(T.mut) }
            ForEach(rows, id: \.self) { id in
                let p = byId[id]
                let company = p?.companies.compactMap { store.byId[$0]?.name }.joined(separator: " / ") ?? ""
                VStack(alignment: .leading, spacing: 4) {
                    Text(p?.title ?? "A role that is no longer open").font(T.sans(15, .semibold)).foregroundStyle(p == nil ? T.mut : T.fg)
                    if !company.isEmpty { Text(company).font(T.mono(11.5)).foregroundStyle(T.mut) }
                    if let p { JobActions(id: id, title: p.title, company: company, compact: true) }
                }
                .padding(.vertical, 6)
                .overlay(alignment: .bottom) { Rectangle().fill(T.line).frame(height: 1) }
            }
        }
    }
}
