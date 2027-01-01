import Foundation
import Observation

/// Where a secret is kept: the Keychain in the app (Keychain.swift), a dictionary in the tests.
protocol SecretStore {
    func get(_ name: String) -> String?
    func set(_ name: String, _ value: String) throws
    func delete(_ name: String) throws
}

/// Sign-in, your Claude key and the admin's MCP research providers (#188), as in the web app.
///
/// Sign-in is the web app's email code (POST /api/auth/request, /api/auth/verify). The session
/// cookie lands in the shared cookie store, so every later request to the server carries it.
/// Only the admin (the server's ADMIN_EMAIL) sees MCP research: the server checks the role on
/// every /api/research call, and this app shows the section only when /api/auth/me says owner.
@MainActor @Observable
final class Account {
    enum Step { case email, code }
    struct Me: Decodable { let signedIn: Bool; let available: Bool?; let session: Session? }
    struct Session: Decodable { let role: String? }
    struct Provider: Decodable, Identifiable { let id: String; let name: String; let enabled: Bool; let ownerOnly: Bool?; let lastStatus: String?; let lastCheckAt: String? }
    struct Providers: Decodable { let providers: [Provider] }
    /// What a connection test answers (scanner/src/research.ts test).
    struct Tested: Decodable { let status: String; let error: String?; let ms: Double?; let toolCount: Int? }

    var signedIn = false
    var role: String?
    var available = true
    var step: Step = .email
    var email = ""
    var note = ""
    var busy = false
    var providers: [Provider] = []
    /// What went wrong, or right, with the last provider action (#354).
    var providerNote = ""
    var claudeKeySaved = false

    var isAdmin: Bool { signedIn && role == "owner" }

    @ObservationIgnored private let keys: SecretStore
    @ObservationIgnored private let send: Send
    private static let keyName = "claude-api-key"

    init(keys: SecretStore = Keychain(), send: @escaping Send = Http.send) {
        self.keys = keys
        self.send = send
        claudeKeySaved = claudeKey != nil
    }

    func refresh() async {
        guard let res = try? await send(Http.request("/api/auth/me")), res.1 == 200, let me = try? JSONDecoder().decode(Me.self, from: res.0) else { return }
        signedIn = me.signedIn
        role = me.session?.role
        available = me.available ?? true
        if isAdmin { await loadProviders() } else { providers = [] }
    }

    func sendCode() async {
        busy = true; defer { busy = false }
        do {
            let (data, status) = try await send(Http.request("/api/auth/request", body: ["email": email.trimmingCharacters(in: .whitespaces)]))
            note = Http.said(data) ?? (status == 200 ? "If that address may sign in, a code is on its way." : "Could not send a code (\(status)).")
            if status == 200 { step = .code }
        } catch { note = error.localizedDescription }
    }

    func verify(_ code: String) async {
        busy = true; defer { busy = false }
        do {
            let (data, status) = try await send(Http.request("/api/auth/verify", body: ["email": email.trimmingCharacters(in: .whitespaces), "code": code.trimmingCharacters(in: .whitespaces)]))
            if status == 200 { note = "Signed in."; step = .email; await refresh() } else { note = Http.said(data) ?? "That code is wrong or has expired." }
        } catch { note = error.localizedDescription }
    }

    /// Signed out only once the server has ended the session: until then the cookie still works.
    func signOut() async {
        do {
            _ = try Http.ok(try await send(Http.request("/api/auth/signout", body: [:])))
            signedIn = false; role = nil; providers = []; providerNote = ""; note = "Signed out."
        } catch { note = "Could not sign out: \(error.localizedDescription)" }
    }

    func loadProviders() async {
        guard isAdmin else { return }
        do { providers = try JSONDecoder().decode(Providers.self, from: Http.ok(try await send(Http.request("/api/research/providers")))).providers }
        catch { providerNote = [providerNote, "Could not load the providers: \(error.localizedDescription)"].filter { !$0.isEmpty }.joined(separator: " ") }
    }

    /// Admin only: turns a provider on or off (POST /api/research/providers/:id/update).
    func setEnabled(_ p: Provider, _ on: Bool) async {
        guard isAdmin else { return }
        providerNote = ""
        do { _ = try Http.ok(try await send(Http.request("/api/research/providers/\(p.id)/update", body: ["enabled": on]))) }
        catch { providerNote = "\(p.name) was not turned \(on ? "on" : "off"): \(error.localizedDescription)" }
        await loadProviders()
    }

    /// Admin only: checks a provider's MCP server answers (POST …/test).
    func test(_ p: Provider) async {
        guard isAdmin else { return }
        providerNote = "Testing \(p.name)…"
        do {
            let t = try JSONDecoder().decode(Tested.self, from: Http.ok(try await send(Http.request("/api/research/providers/\(p.id)/test", body: [:]))))
            switch t.status {
            case "ok": providerNote = "\(p.name): connected" + (t.toolCount.map { ", \($0) tools" } ?? "") + "."
            case "auth_required": providerNote = "\(p.name): the server wants a sign-in or token."
            default: providerNote = "\(p.name): \(t.error ?? t.status)"
            }
        } catch { providerNote = "\(p.name) was not tested: \(error.localizedDescription)" }
        await loadProviders()
    }

    // MARK: Claude key, kept in the Keychain on this device only (never sent to Borderless)

    var claudeKey: String? { keys.get(Self.keyName) }

    /// Saves the key and says how that went: "Saved." only when it really is (#354).
    func saveClaudeKey(_ key: String) -> (ok: Bool, note: String) {
        let k = key.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !k.isEmpty else { return (false, "Paste a key first.") }
        do { try keys.set(Self.keyName, k) } catch { claudeKeySaved = claudeKey != nil; return (false, "The key was not saved: \(error.localizedDescription)") }
        claudeKeySaved = true
        return (true, "Saved.")
    }
    func removeClaudeKey() -> String {
        do { try keys.delete(Self.keyName) } catch { return "The key was not removed: \(error.localizedDescription)" }
        claudeKeySaved = false
        return "Removed."
    }
    /// Checks the key with Anthropic directly (GET /v1/models).
    func testClaudeKey() async -> String {
        guard let key = claudeKey else { return "No key saved." }
        var r = URLRequest(url: URL(string: "https://api.anthropic.com/v1/models?limit=1")!)
        r.setValue(key, forHTTPHeaderField: "x-api-key")
        r.setValue("2023-06-01", forHTTPHeaderField: "anthropic-version")
        guard let (_, s) = try? await send(r) else { return "Anthropic could not be reached." }
        return s == 200 ? "Key works." : s == 401 ? "Anthropic did not accept this key." : "Anthropic answered \(s)."
    }
}
