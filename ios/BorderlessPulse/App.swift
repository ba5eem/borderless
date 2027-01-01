import SwiftUI

@main @MainActor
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
    @State private var typing = false      // the keyboard covers the tab bar, as it does the system's

    var body: some View {
        @Bindable var store = store
        Group {
            if store.pulse != nil {
                VStack(spacing: 0) {
                    // Keeps each tab once it has been opened; its own bar is hidden (see TabBar).
                    TabView(selection: $store.tab) {
                        stack(.discover) { DiscoverView() }.tag(Tab.discover)
                        stack(.watchlist) { WatchlistView() }.tag(Tab.watchlist)
                        stack(.opportunities) { MatchesView() }.tag(Tab.opportunities)
                        stack(.applications) { ApplicationsView() }.tag(Tab.applications)
                        stack(.intelligence) { IntelligenceView() }.tag(Tab.intelligence)
                    }
                    if !typing { TabBar() }
                }
                .background(T.bg)
                .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillShowNotification)) { _ in typing = true }
                .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillHideNotification)) { _ in typing = false }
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
        .alert("Saved data could not be read", isPresented: Binding(get: { store.savedNotice != nil }, set: { if !$0 { store.savedNotice = nil } })) {
            Button("OK") { store.savedNotice = nil }
        } message: { Text(store.savedNotice ?? "") }
        .task {
            Launch.apply(store)
            await store.load()
            Launch.ready(store)
        }
    }

    private func stack<V: View>(_ t: Tab, @ViewBuilder _ root: () -> V) -> some View {
        NavigationStack(path: Binding(get: { store.paths[t] ?? [] }, set: { store.paths[t] = $0 })) {
            root()
                .toolbar(.hidden, for: .tabBar)
                .navigationDestination(for: String.self) { CompanyView(id: $0).toolbar(.hidden, for: .tabBar) }
        }
        .toolbar(.hidden, for: .tabBar)
    }
}

/// The five areas along the bottom. Drawn here because the system's bar slides an oval highlight
/// over itself on every switch (#233), and that cannot be turned off.
struct TabBar: View {
    @Environment(AppStore.self) private var store
    private static let items: [(Tab, String, String)] = [
        (.discover, "Discover", "square.grid.3x3"), (.watchlist, "Watchlist", "star"), (.opportunities, "Opportunities", "scope"),
        (.applications, "Applications", "briefcase"), (.intelligence, "Intelligence", "waveform.path.ecg"),
    ]
    var body: some View {
        HStack(spacing: 0) {
            ForEach(Self.items, id: \.0) { tab, name, icon in
                let on = store.tab == tab
                Button {
                    // A second tap goes back to the start of the tab.
                    if on { store.paths[tab] = [] } else { store.go(tab) }
                } label: {
                    VStack(spacing: 4) {
                        Image(systemName: icon).font(.system(size: 18)).frame(height: 22)
                        Text(name).font(.system(size: 10, weight: .medium)).lineLimit(1).minimumScaleFactor(0.8)
                    }
                    .foregroundStyle(on ? T.blue : T.mut)
                    .frame(maxWidth: .infinity).frame(height: 50).contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel(name)
                .accessibilityAddTraits(on ? .isSelected : [])
            }
        }
        .background(T.bar.ignoresSafeArea(edges: .bottom))
        .overlay(alignment: .top) { Rectangle().fill(T.line).frame(height: 1) }
        .accessibilityElement(children: .contain)
        .accessibilityAddTraits(.isTabBar)
    }
}
