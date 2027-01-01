import SwiftUI

/// The actions on a role, the same as the web app's (web/jobui.ts jobActions, #186):
/// Apply, Read, Save, Prep, Mark applied, Report, Hide.
struct JobActions: View {
    @Environment(AppStore.self) private var store
    @Environment(\.openURL) private var openURL
    let id: Int
    let title: String
    let company: String
    var url: String? = nil
    var read: (() -> Void)? = nil

    var body: some View {
        let m = store.marks
        let ap = m.applied.contains(id), sv = m.saved.contains(id), hid = m.hidden.contains(id)
        let prepping = m.prep[id]?.since != nil, prepSec = m.prepSeconds(id)
        FlowRow(spacing: 6) {
            ActionButton(title: "Apply", systemImage: "arrow.up.right", tint: T.blue) { Task { await apply() } }
            if let read { ActionButton(title: "Read", systemImage: "doc.text", action: read) }
            ActionButton(title: sv ? "Saved" : "Save", systemImage: sv ? "star.fill" : "star", on: sv) { quiet { store.toggle(\.saved, id, url: url) } }
                .accessibilityLabel(sv ? "Saved. Tap to unsave" : "Save to Applications")
            ActionButton(title: prepping ? "Prepping \(mins(prepSec))" : prepSec > 0 ? "Prep \(mins(prepSec))" : "Prep", systemImage: "timer", on: prepping) { quiet { store.togglePrep(id, url: url) } }
                .accessibilityLabel(prepping ? "Stop the prep timer" : "Start a prep timer for this role")
            // The label keeps one width in both states so the row does not jump (#186).
            ActionButton(title: ap ? "Applied" : "Mark applied", systemImage: "checkmark", on: ap) { quiet { store.toggle(\.applied, id, url: url) } }
                .accessibilityLabel(ap ? "Applied. Tap to undo" : "Mark applied")
            // Only when signed in, as on the web (#199).
            if store.account.signedIn { Menu {
                ForEach(Self.reasons, id: \.0) { r in Button(r.1) { report(r.0) } }
            } label: {
                ActionLabel(title: m.reported[id] != nil ? "Reported" : "Report", systemImage: "flag", on: m.reported[id] != nil)
            }
            .accessibilityLabel("Report a problem with this listing") }
            ActionButton(title: nil, systemImage: hid ? "eye" : "eye.slash") { quiet { store.toggle(\.hidden, id) } }
                .accessibilityLabel(hid ? "Show again" : "Hide")
        }
    }

    /// Marks change without animating the list around them: the stutter in #186.
    private func quiet(_ f: () -> Void) { var t = Transaction(); t.disablesAnimations = true; withTransaction(t, f) }
    private func mins(_ s: Double) -> String { s < 3600 ? "\(Int(s / 60))m" : String(format: "%dh%02dm", Int(s / 3600), Int(s.truncatingRemainder(dividingBy: 3600) / 60)) }

    private func apply() async {
        var u = url
        if u == nil { u = await store.postingInfo(id)?.url }
        if let u, u.hasPrefix("http"), let link = URL(string: u) { openURL(link) }
    }

    // Keep in step with REASONS in web/report.ts.
    static let reasons: [(String, String)] = [
        ("hybrid", "Hybrid"), ("onsite", "Office or on-site"), ("country_limited", "Remote, but one country or region only"),
        ("closed", "Closed or dead link"), ("duplicate", "Duplicate"), ("not_a_job", "Not a real job"),
        ("wrong_category", "Wrong role type"), ("other", "Something else"),
    ]
    /// A pre-filled GitHub issue (web/report.ts issueLink), and the role is hidden as in the web app.
    private func report(_ reason: String) {
        let label = Self.reasons.first { $0.0 == reason }?.1 ?? reason
        let code: (String) -> String = { "`" + $0.replacingOccurrences(of: "`", with: "'") + "`" }
        let body = ["Reported from the iOS app as **\(label)**.", "", "- Role: \(code(title))", "- Company: \(code(company))",
                    "- Posting: \(url ?? "–")", "- Borderless posting id: \(code(String(id)))"].joined(separator: "\n")
        var c = URLComponents(string: "https://github.com/ba5eem/borderless/issues/new")!
        c.queryItems = [URLQueryItem(name: "title", value: String("Bad listing (\(reason.replacingOccurrences(of: "_", with: " "))): \(title) at \(company)".prefix(240))),
                        URLQueryItem(name: "body", value: body), URLQueryItem(name: "labels", value: "from-app,bad-listing,listing:\(reason)")]
        quiet { store.report(id, reason) }
        if let u = c.url { openURL(u) }
    }
}
