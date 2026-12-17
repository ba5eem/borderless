import SwiftUI

/// Discover (#183): the same area as the web app's, with the employer matrix and the overview
/// charts as its two views.
struct DiscoverView: View {
    @Environment(AppStore.self) private var store

    var body: some View {
        @Bindable var store = store
        VStack(spacing: 0) {
            Picker("View", selection: $store.discoverCharts) {
                Text("Employers").tag(false)
                Text("Overview").tag(true)
            }
            .pickerStyle(.segmented)
            .padding(.horizontal, T.pad).padding(.vertical, 8)
            .background(T.bg)
            if store.discoverCharts { PulseView() } else { MatrixView() }
        }
        .background(T.bg)
        .toolbar(.hidden, for: .navigationBar)
    }
}
