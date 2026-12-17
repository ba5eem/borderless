import Foundation
import Observation
import Security

/// Sign-in, your Claude key and the admin's MCP research providers (#188), as in the web app.
///
/// Sign-in is the web app's email code (POST /api/auth/request, /api/auth/verify). The session
/// cookie lands in the shared cookie store, so every later request to the server carries it.
/// Only the admin (the server's ADMIN_EMAIL) sees MCP research: the server checks the role on
/// every /api/research call, and this app shows the section only when /api/auth/me says owner.
@Observable
final class Account {
    enum Step { case email, code }
    struct Me: Decodable { let signedIn: Bool; let available: Bool?; let session: Session? }
    struct Session: Decodable { let role: String? }
    struct Provider: Decodable, Identifiable { let id: String; let name: String; let enabled: Bool; let ownerOnly: Bool?; let lastStatus: String?; let lastCheckAt: String? }
    struct Providers: Decodable { let providers: [Provider] }

    var signedIn = false
    var role: String?
    var available = true
    var step: Step = .email
    var email = ""
    var note = ""
    var busy = false
    var providers: [Provider] = []
    var claudeKeySaved = Keychain.get("claude-api-key") != nil

    var isAdmin: Bool { signedIn && role == "owner" }

    private let base = AppStore.base
    private var origin: String { "\(base.scheme ?? "https")://\(base.host ?? "")" }

    private func request(_ path: String, body: [String: String]? = nil) async throws -> (Data, Int) {
        var r = URLRequest(url: base.appending(path: path))
        if let body {
            r.httpMethod = "POST"
            r.setValue("application/json", forHTTPHeaderField: "content-type")
            r.setValue(origin, forHTTPHeaderField: "origin") // the server refuses cross-site writes
            r.httpBody = try JSONSerialization.data(withJSONObject: body)
        }
        let (data, resp) = try await URLSession.shared.data(for: r)
        return (data, (resp as? HTTPURLResponse)?.statusCode ?? 0)
    }
    private func message(_ data: Data, _ fallback: String) -> String {
        (try? JSONDecoder().decode([String: String].self, from: data))?["message"]
            ?? (try? JSONDecoder().decode([String: String].self, from: data))?["error"] ?? fallback
    }

    @MainActor func refresh() async {
        guard let res = try? await request("/api/auth/me"), res.1 == 200, let me = try? JSONDecoder().decode(Me.self, from: res.0) else { return }
        signedIn = me.signedIn
        role = me.session?.role
        available = me.available ?? true
        if isAdmin { await loadProviders() } else { providers = [] }
    }

    @MainActor func sendCode() async {
        busy = true; defer { busy = false }
        do {
            let (data, status) = try await request("/api/auth/request", body: ["email": email.trimmingCharacters(in: .whitespaces)])
            note = message(data, status == 200 ? "If that address may sign in, a code is on its way." : "Could not send a code (\(status)).")
            if status == 200 { step = .code }
        } catch { note = error.localizedDescription }
    }

    @MainActor func verify(_ code: String) async {
        busy = true; defer { busy = false }
        do {
            let (data, status) = try await request("/api/auth/verify", body: ["email": email.trimmingCharacters(in: .whitespaces), "code": code.trimmingCharacters(in: .whitespaces)])
            if status == 200 { note = "Signed in."; step = .email; await refresh() } else { note = message(data, "That code is wrong or has expired.") }
        } catch { note = error.localizedDescription }
    }

    @MainActor func signOut() async {
        _ = try? await request("/api/auth/signout", body: [:])
        signedIn = false; role = nil; providers = []; note = "Signed out."
    }

    @MainActor func loadProviders() async {
        guard isAdmin, let res = try? await request("/api/research/providers"), res.1 == 200,
              let p = try? JSONDecoder().decode(Providers.self, from: res.0) else { return }
        providers = p.providers
    }

    /// Admin only: turns a provider on or off (POST /api/research/providers/:id/update).
    @MainActor func setEnabled(_ p: Provider, _ on: Bool) async {
        guard isAdmin else { return }
        var r = URLRequest(url: base.appending(path: "/api/research/providers/\(p.id)/update"))
        r.httpMethod = "POST"
        r.setValue("application/json", forHTTPHeaderField: "content-type")
        r.setValue(origin, forHTTPHeaderField: "origin")
        r.httpBody = try? JSONSerialization.data(withJSONObject: ["enabled": on])
        _ = try? await URLSession.shared.data(for: r)
        await loadProviders()
    }

    /// Admin only: checks a provider's MCP server answers (POST …/test).
    @MainActor func test(_ p: Provider) async {
        guard isAdmin else { return }
        _ = try? await request("/api/research/providers/\(p.id)/test", body: [:])
        await loadProviders()
    }

    // MARK: Claude key, kept in the Keychain on this device only (never sent to Borderless)
    func saveClaudeKey(_ key: String) {
        let k = key.trimmingCharacters(in: .whitespacesAndNewlines)
        if k.isEmpty { Keychain.delete("claude-api-key") } else { Keychain.set("claude-api-key", k) }
        claudeKeySaved = !k.isEmpty
    }
    /// Checks the key with Anthropic directly (GET /v1/models).
    @MainActor func testClaudeKey() async -> String {
        guard let key = Keychain.get("claude-api-key") else { return "No key saved." }
        var r = URLRequest(url: URL(string: "https://api.anthropic.com/v1/models?limit=1")!)
        r.setValue(key, forHTTPHeaderField: "x-api-key")
        r.setValue("2023-06-01", forHTTPHeaderField: "anthropic-version")
        guard let res = try? await URLSession.shared.data(for: r), let s = (res.1 as? HTTPURLResponse)?.statusCode else { return "Anthropic could not be reached." }
        return s == 200 ? "Key works." : s == 401 ? "Anthropic did not accept this key." : "Anthropic answered \(s)."
    }
}

/// A small Keychain wrapper for one generic password per name.
enum Keychain {
    private static func query(_ name: String) -> [String: Any] {
        [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: "borderless", kSecAttrAccount as String: name]
    }
    static func set(_ name: String, _ value: String) {
        delete(name)
        var q = query(name)
        q[kSecValueData as String] = Data(value.utf8)
        q[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        SecItemAdd(q as CFDictionary, nil)
    }
    static func get(_ name: String) -> String? {
        var q = query(name)
        q[kSecReturnData as String] = true
        q[kSecMatchLimit as String] = kSecMatchLimitOne
        var out: AnyObject?
        guard SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess, let d = out as? Data else { return nil }
        return String(data: d, encoding: .utf8)
    }
    static func delete(_ name: String) { SecItemDelete(query(name) as CFDictionary) }
}
