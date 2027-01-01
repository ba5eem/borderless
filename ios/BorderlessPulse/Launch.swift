import Foundation

/// Launch arguments for screenshots and the UI tests (ios/BorderlessPulseUITests):
/// - -screen discover|watchlist|opportunities|applications|intelligence (or pulse|matrix|matches)|company:<id>
/// - -demoData: read the bundled DemoData folder instead of the API, so every run sees the same companies, offline,
///   and keep the watchlist, marks and profile apart from yours, so a test run on your phone leaves them alone.
/// - -resetData, with -demoData only: start with nothing saved (no watchlist, no marks, an empty profile).
enum Launch {
    static func has(_ flag: String) -> Bool { ProcessInfo.processInfo.arguments.contains(flag) }
    static let demoData = has("-demoData")
    static let resetData = demoData && has("-resetData")   // never your own data
    /// The companies already watched on demo data, so the App Store's Watchlist has something in it. You start with none.
    static let demoWatch: Set<String> = demoData && !resetData ? ["gitlab", "automattic", "zapier"] : []
    /// Where the watchlist, marks and profile are saved: a separate store while on demo data.
    static let defaults: UserDefaults = demoData ? (UserDefaults(suiteName: "dev.cyclebyte.borderless.demo") ?? .standard) : .standard

    /// The bundled copy of an API path (ios/scripts/gen-demo-data.ts), or nil for one it does not hold.
    static func demo(_ path: String) -> Data? {
        let name: String
        switch path {
        case "/api/pulse": name = "pulse"
        case "/api/open": name = "open"
        case let p where p.hasPrefix("/api/companies/"): name = "company-" + (String(p.dropFirst("/api/companies/".count)).removingPercentEncoding ?? "")
        default: return nil
        }
        guard let url = Bundle.main.url(forResource: name, withExtension: "json", subdirectory: "DemoData") else { return nil }
        return try? Data(contentsOf: url)
    }

    /// Opens the screen named by -screen, before the data loads.
    @MainActor static func apply(_ store: AppStore) {
        let a = ProcessInfo.processInfo.arguments
        guard let i = a.firstIndex(of: "-screen"), i + 1 < a.count else { return }
        let v = a[i + 1]
        if v.hasPrefix("company:") { store.tab = .discover; store.paths[.discover] = [String(v.dropFirst(8))] }
        else if v == "pulse" { store.discover(charts: true) }
        else if let t = Tab(legacy: v) { store.tab = t }
    }

    /// For the screenshot script and the UI tests: called once the data is on screen.
    @MainActor static func ready(_ store: AppStore) {
        guard has("-screen") else { return }
        // Say the data is on screen, so it need not guess a wait.
        if store.pulse != nil, store.rolesReady, let dir = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first {
            try? "ready".write(to: dir.appendingPathComponent("screenshot-ready"), atomically: true, encoding: .utf8)
        }
    }
}
