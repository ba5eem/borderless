import SwiftUI

/// Applications (#183): roles you saved, are preparing and applied to, as in the web app.
/// Marks are kept on this phone only.
struct ApplicationsView: View {
    @Environment(AppStore.self) private var store
    @Environment(\.openURL) private var openURL

    var body: some View {
        let a = store.applications
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 0) {
                HStack(alignment: .firstTextBaseline) {
                    Text("APPLICATIONS").font(.system(size: 15, weight: .semibold).width(.condensed)).tracking(0.9)
                    Text("\(a.applied.count) applied").font(T.mono(12)).foregroundStyle(T.mut)
                    Spacer()
                }
                .padding(.horizontal, T.pad).padding(.vertical, 12)
                .overlay(alignment: .bottom) { Rectangle().fill(T.line).frame(height: 1) }
                group("Saved", a.saved, empty: "Press Save on a role to keep it here.")
                group("Preparing", a.preparing, empty: "Press Prep on a role to time your application.")
                group("Applied", a.applied, empty: "Press Mark applied once you have applied on the company’s site.")
                Hint("Saved on this phone only.").padding(T.pad)
            }
        }
        .background(T.bg)
        .toolbar(.hidden, for: .navigationBar)
    }

    private func group(_ title: String, _ rows: [AppStore.Application], empty: String) -> some View {
        Sec("\(title) · \(rows.count)") {
            if rows.isEmpty { Text(empty).font(T.sans(13)).foregroundStyle(T.mut) }
            ForEach(rows) { r in
                VStack(alignment: .leading, spacing: 4) {
                    Text(r.title).font(T.sans(15, .semibold)).foregroundStyle(r.state == .open ? T.fg : T.mut)
                    if !r.company.isEmpty { Text(r.company).font(T.mono(11.5)).foregroundStyle(T.mut) }
                    if r.state == .open { JobActions(id: r.id, title: r.title, company: r.company, url: r.url) } else { closed(r) }
                }
                .padding(.vertical, 6)
                .overlay(alignment: .bottom) { Rectangle().fill(T.line).frame(height: 1) }
            }
        }
    }

    /// A role that closed can still be opened, its timer stopped, and it can be taken off the list (#374).
    private func closed(_ r: AppStore.Application) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            if r.state == .closed { Text("No longer open").font(T.mono(11.5)).foregroundStyle(T.red2) }
            FlowRow(spacing: 6) {
                if let s = r.url, s.hasPrefix("http"), let u = URL(string: s) { ActionButton(title: "Open posting", systemImage: "arrow.up.right", tint: T.blue) { openURL(u) } }
                if r.prepping { ActionButton(title: "Stop timer", systemImage: "timer", on: true) { store.togglePrep(r.id) } }
                ActionButton(title: "Remove", systemImage: "trash") { store.forget(r.id) }
                    .accessibilityLabel("Remove \(r.title) from Applications")
            }
        }
    }
}
