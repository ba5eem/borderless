import SwiftUI

@main
struct BorderlessPulseApp: App {
    @State private var store = AppStore()
    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(store)
                .preferredColorScheme(.dark)
                .tint(T.blue)
        }
    }
}

/// The web app's five areas as tabs (#183), each its own navigation stack; a company profile is pushed full screen.
struct RootView: View {
    @Environment(AppStore.self) private var store

    var body: some View {
        @Bindable var store = store
        Group {
            if store.pulse != nil {
                TabView(selection: $store.tab) {
                    stack(.discover) { DiscoverView() }.tabItem { Label("Discover", systemImage: "square.grid.3x3") }.tag(Tab.discover)
                    stack(.watchlist) { WatchlistView() }.tabItem { Label("Watchlist", systemImage: "star") }.tag(Tab.watchlist)
                    stack(.opportunities) { MatchesView() }.tabItem { Label("Opportunities", systemImage: "scope") }.tag(Tab.opportunities)
                    stack(.applications) { ApplicationsView() }.tabItem { Label("Applications", systemImage: "briefcase") }.tag(Tab.applications)
                    stack(.intelligence) { IntelligenceView() }.tabItem { Label("Intelligence", systemImage: "waveform.path.ecg") }.tag(Tab.intelligence)
                }
            } else if let err = store.loadError {
                VStack(spacing: 12) {
                    Text("Could not load hiring data.").font(T.sans(15, .semibold))
                    Text(err).font(T.mono(12)).foregroundStyle(T.mut).multilineTextAlignment(.center)
                    Button("Try again") { Task { await store.load() } }
                }.padding().frame(maxWidth: .infinity, maxHeight: .infinity).background(T.bg)
            } else {
                VStack(spacing: 10) { ProgressView().tint(T.blue); Text("Loading hiring data…").font(T.mono(12)).foregroundStyle(T.mut) }
                    .frame(maxWidth: .infinity, maxHeight: .infinity).background(T.bg)
            }
        }
        .task {
            await store.load()
            Launch.apply(store)
        }
    }

    private func stack<V: View>(_ t: Tab, @ViewBuilder _ root: () -> V) -> some View {
        NavigationStack(path: Binding(get: { store.paths[t] ?? [] }, set: { store.paths[t] = $0 })) {
            root().navigationDestination(for: String.self) { CompanyView(id: $0) }
        }
        .toolbarBackground(T.bar, for: .tabBar)
        .toolbarBackground(.visible, for: .tabBar)
    }
}

/// Launch arguments for screenshots and UI checks: -screen discover|watchlist|opportunities|applications|intelligence (or pulse|matrix|matches)|company:<id>
enum Launch {
    static func apply(_ store: AppStore) {
        let a = ProcessInfo.processInfo.arguments
        guard let i = a.firstIndex(of: "-screen"), i + 1 < a.count else { return }
        let v = a[i + 1]
        if v.hasPrefix("company:") { store.tab = .discover; store.paths[.discover] = [String(v.dropFirst(8))] }
        else if v == "pulse" { store.discover(charts: true) }
        else if let t = Tab(legacy: v) { store.tab = t }
        // For the screenshot script: say the data is on screen, so it need not guess a wait.
        if store.pulse != nil, let dir = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first {
            try? "ready".write(to: dir.appendingPathComponent("screenshot-ready"), atomically: true, encoding: .utf8)
        }
    }
}
