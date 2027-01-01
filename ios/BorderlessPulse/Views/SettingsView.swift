import SwiftUI

/// Profile used for title filters and eligibility (the web app's ✦ Settings).
struct SettingsView: View {
    @Environment(AppStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var stackText = ""
    @State private var languageText = ""
    @State private var code = ""
    @State private var keyText = ""
    @State private var keyNote = ""
    @State private var copied = false

    var body: some View {
        let profile = store.mine.profile
        var counts: [Int: Int] = [:]
        for p in store.postings { for i in p.cats { counts[i, default: 0] += 1 } }
        let top = counts.sorted { $0.value > $1.value }.prefix(18)
        return ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                HStack { Lbl("Profile and settings"); Spacer(); Button { dismiss() } label: { Image(systemName: "xmark").frame(width: 40, height: 40) }.foregroundStyle(T.fg2).accessibilityLabel("Close") }
                VStack(alignment: .leading, spacing: 6) {
                    Lbl("Citizenship", small: true)
                    field(text(\.citizenship), "e.g. United States, or US, Ireland")
                    Hint("The countries you are a citizen of, comma separated. Roles limited to other countries are marked as not open to you.")
                }
                VStack(alignment: .leading, spacing: 6) {
                    Lbl("Country you are based in · optional", small: true)
                    TextField("", text: Binding(get: { store.mine.profile.livesIn }, set: { store.mine.profile.livesIn = $0 }), prompt: Text("Country").foregroundStyle(T.mut))
                        .font(T.sans(16)).padding(.horizontal, 10).frame(height: 44).background(T.bg).overlay(Rectangle().strokeBorder(T.line2))
                }
                VStack(alignment: .leading, spacing: 6) {
                    Lbl("Which roles to list", small: true)
                    WhereBar()
                    Hint("Worldwide only lists roles open from anywhere. The + chips add US-only roles, roles limited to your countries and roles that do not say where.")
                }
                VStack(alignment: .leading, spacing: 6) {
                    Lbl("Languages you work in · comma separated", small: true)
                    field($languageText, "english, spanish")
                    Hint("A role whose title asks for another language is left out.")
                }
                VStack(alignment: .leading, spacing: 8) {
                    Picker2(label: "Your level", value: text(\.level), options: [("", "Every level")] + Seeker.levels)
                    Picker2(label: "How far from it", value: text(\.urgency), options: [("", "No preference")] + Seeker.urgencies)
                    Hint("Only what a title says counts: a role that names no level always stays.")
                }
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
                }
                accountSection
                // The key is only for the admin's research: the app does no Claude scoring (#388). One saved earlier can still be removed.
                if store.account.isAdmin || store.account.claudeKeySaved { claudeSection }
                if store.account.isAdmin { researchSection }
                unreadableSection
                Hint("Your profile and marks are saved on this device only.")
            }
            .padding(T.pad)
        }
        .background(T.panel)
        .onAppear { stackText = profile.stack.joined(separator: ", "); languageText = profile.languages.joined(separator: ", ") }
        // Kept as you type: closing the sheet without Return used to lose the stack (#320).
        .onChange(of: stackText) { _, v in
            let l = Profile.words(v)
            if l != store.mine.profile.stack { store.mine.profile.stack = l }
        }
        .onChange(of: languageText) { _, v in
            let l = Profile.words(v)
            if l != store.mine.profile.languages { store.mine.profile.languages = l }
        }
        .task { await store.account.refresh() }
        .presentationDetents([.large])
    }

    private func text(_ part: WritableKeyPath<Profile, String>) -> Binding<String> {
        Binding(get: { store.mine.profile[keyPath: part] }, set: { store.mine.profile[keyPath: part] = $0 })
    }

    private func field(_ text: Binding<String>, _ prompt: String, secure: Bool = false) -> some View {
        Group {
            if secure { SecureField("", text: text, prompt: Text(prompt).foregroundStyle(T.mut)) }
            else { TextField("", text: text, prompt: Text(prompt).foregroundStyle(T.mut)) }
        }
        .font(T.sans(16)).textInputAutocapitalization(.never).autocorrectionDisabled()
        .padding(.horizontal, 10).frame(height: 44).background(T.bg).overlay(Rectangle().strokeBorder(T.line2))
    }

    /// ✦ Claude: your own API key, in the Keychain on this phone only.
    private var claudeSection: some View {
        let a = store.account
        return VStack(alignment: .leading, spacing: 8) {
            Lbl("✦ Claude", small: true)
            Text(a.claudeKeySaved ? "Key saved in this phone’s Keychain. It goes only to Anthropic, never to Borderless. Only the admin’s MCP research uses it." : "For MCP research: add your Anthropic API key. It is kept in this phone’s Keychain and sent only to Anthropic.")
                .font(T.sans(13)).foregroundStyle(T.mut)
            field($keyText, a.claudeKeySaved ? "Replace key (sk-ant-…)" : "sk-ant-…", secure: true)
            HStack(spacing: 6) {
                ActionButton(title: "Save key", systemImage: "key") { let r = a.saveClaudeKey(keyText); if r.ok { keyText = "" }; keyNote = r.note }
                if a.claudeKeySaved {
                    ActionButton(title: "Test") { Task { keyNote = await a.testClaudeKey() } }
                    ActionButton(title: "Remove") { keyNote = a.removeClaudeKey() }
                }
            }
            if !keyNote.isEmpty { Text(keyNote).font(T.mono(12)).foregroundStyle(T.fg2) }
        }
    }

    /// Sign in with the web app's email code.
    private var accountSection: some View {
        @Bindable var a = store.account
        return VStack(alignment: .leading, spacing: 8) {
            Lbl("Account", small: true)
            if a.signedIn {
                Text(a.isAdmin ? "Signed in as the admin." : "Signed in.").font(T.sans(14))
                ActionButton(title: "Sign out", systemImage: "rectangle.portrait.and.arrow.right") { Task { await a.signOut() } }
            } else if a.step == .email {
                field($a.email, "you@example.com").keyboardType(.emailAddress).textContentType(.emailAddress)
                ActionButton(title: a.busy ? "Sending…" : "Email me a sign-in code", systemImage: "envelope") { Task { await a.sendCode() } }
            } else {
                field($code, "6-digit code").keyboardType(.numberPad).textContentType(.oneTimeCode)
                HStack(spacing: 6) {
                    ActionButton(title: a.busy ? "Checking…" : "Sign in", systemImage: "checkmark") { Task { await a.verify(code); code = "" } }
                    ActionButton(title: "Use another address") { a.step = .email }
                }
            }
            if !a.note.isEmpty { Text(a.note).font(T.mono(12)).foregroundStyle(T.fg2) }
        }
    }

    /// Saved data this app could not read, kept as it was (#384).
    @ViewBuilder private var unreadableSection: some View {
        let kept = Saved.kept(Launch.defaults)
        if !kept.isEmpty {
            VStack(alignment: .leading, spacing: 8) {
                Lbl("Saved data that could not be read", small: true)
                Text("It is kept on this phone as it was. Copy it before you delete the app.").font(T.sans(13)).foregroundStyle(T.mut)
                ActionButton(title: copied ? "Copied" : "Copy it", systemImage: "doc.on.doc", on: copied) { UIPasteboard.general.string = kept.joined(separator: "\n\n"); copied = true }
            }
        }
    }

    /// MCP research providers (HiringCafe and the others): the admin only, checked by the server too.
    private var researchSection: some View {
        let a = store.account
        return VStack(alignment: .leading, spacing: 8) {
            Lbl("Research · MCP (admin)", small: true)
            if a.providers.isEmpty { Text("No providers loaded.").font(T.sans(13)).foregroundStyle(T.mut) }
            ForEach(a.providers) { p in
                HStack(spacing: 8) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(p.name).font(T.sans(14, .semibold))
                        Text([p.lastStatus.map { "last check: \($0)" }, p.lastCheckAt.map { fmtDay(String($0.prefix(10))) }].compactMap { $0 }.joined(separator: " · "))
                            .font(T.mono(11)).foregroundStyle(T.mut)
                    }
                    Spacer()
                    ActionButton(title: "Test") { Task { await a.test(p) } }
                    Toggle("", isOn: Binding(get: { p.enabled }, set: { on in Task { await a.setEnabled(p, on) } })).labelsHidden().tint(T.blue)
                }
                .padding(.vertical, 4)
            }
            if !a.providerNote.isEmpty { Text(a.providerNote).font(T.mono(12)).foregroundStyle(T.fg2) }
            let r = store.research
            HStack(spacing: 6) {
                if r.running { ActionButton(title: "Stop", systemImage: "stop") { r.stop() } }
                else { ActionButton(title: "Run now", systemImage: "magnifyingglass") { Task { await r.run(account: a, profile: store.mine.profile) } } }
                if r.running { ProgressView() }
            }
            if !r.note.isEmpty { Text(r.note).font(T.sans(13)) }
            ForEach(r.errors, id: \.self) { Text($0).font(T.sans(12)).foregroundStyle(T.mut) }
            ForEach(r.results) { j in
                VStack(alignment: .leading, spacing: 2) {
                    if let u = URL(string: j.url) { Link(j.title, destination: u).font(T.sans(14, .semibold)) }
                    Text([j.company, j.location, j.mode == "us" ? "US only" : nil, j.provider].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: " · "))
                        .font(T.mono(11)).foregroundStyle(T.mut)
                }
                .padding(.vertical, 3)
            }
            Text("Runs use your Claude key, from this phone, with each provider’s MCP server. Only remote roles open where you live are kept. Providers that need a token run from the web app.")
                .font(T.sans(12.5)).foregroundStyle(T.mut)
        }
    }
}
