import SwiftUI

/// Profile used for title filters and eligibility (the web app's ✦ Settings).
struct SettingsView: View {
    @Environment(AppStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var stackText = ""

    var body: some View {
        let profile = store.mine.profile
        var counts: [Int: Int] = [:]
        for p in store.postings { for i in p.cats { counts[i, default: 0] += 1 } }
        let top = counts.sorted { $0.value > $1.value }.prefix(18)
        return ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                HStack { Lbl("Profile and settings"); Spacer(); Button { dismiss() } label: { Image(systemName: "xmark").frame(width: 40, height: 40) }.foregroundStyle(T.fg2).accessibilityLabel("Close") }
                VStack(alignment: .leading, spacing: 6) {
                    Lbl("You work from", small: true)
                    TextField("", text: Binding(get: { store.mine.profile.livesIn }, set: { store.mine.profile.livesIn = $0 }), prompt: Text("Country").foregroundStyle(T.mut))
                        .font(T.sans(16)).padding(.horizontal, 10).frame(height: 44).background(T.bg).overlay(Rectangle().strokeBorder(T.line2))
                }
                Toggle(isOn: Binding(get: { store.mine.profile.usAuthorized }, set: { store.mine.profile.usAuthorized = $0 })) {
                    Text("US work rights: count US-only remote roles as uncertain").font(T.sans(14))
                }.tint(T.blue)
                VStack(alignment: .leading, spacing: 8) {
                    Lbl("Role types you want · none = every kind", small: true)
                    FlowRow(spacing: 6) {
                        ForEach(Array(top), id: \.key) { i, n in
                            let key = Categories.all[i].key, on = profile.categories.contains(key)
                            Chip(text: Categories.all[i].label, count: n, on: on, small: true) {
                                if on { store.mine.profile.categories.removeAll { $0 == key } } else { store.mine.profile.categories.append(key) }
                            }
                        }
                    }
                }
                VStack(alignment: .leading, spacing: 6) {
                    Lbl("Your stack · comma separated", small: true)
                    TextField("", text: $stackText, prompt: Text("javascript, nodejs, react").foregroundStyle(T.mut))
                        .font(T.sans(16)).textInputAutocapitalization(.never).autocorrectionDisabled()
                        .padding(.horizontal, 10).frame(height: 44).background(T.bg).overlay(Rectangle().strokeBorder(T.line2))
                        .onSubmit { store.mine.profile.stack = stackText.split(separator: ",").map { $0.trimmingCharacters(in: .whitespaces).lowercased() }.filter { !$0.isEmpty } }
                }
                VStack(alignment: .leading, spacing: 6) {
                    Lbl("Claude", small: true)
                    Text("With your API key, Claude checks where each role can be done from and scores it against your profile. Not in this preview build yet.")
                        .font(T.sans(13)).foregroundStyle(T.mut)
                }
                Hint("Saved on this device only.")
            }
            .padding(T.pad)
        }
        .background(T.panel)
        .onAppear { stackText = profile.stack.joined(separator: ", ") }
        .presentationDetents([.large])
    }
}
