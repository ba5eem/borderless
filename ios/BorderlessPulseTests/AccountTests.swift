import XCTest
@testable import BorderlessPulse
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

/// A dictionary for the Keychain, that can be told to refuse.
final class FakeKeys: SecretStore {
    struct Refused: LocalizedError { var errorDescription: String? { "the keychain is locked" } }
    var items: [String: String] = [:], refuses = false
    func get(_ name: String) -> String? { items[name] }
    func set(_ name: String, _ value: String) throws { if refuses { throw Refused() }; items[name] = value }
    func delete(_ name: String) throws { if refuses { throw Refused() }; items[name] = nil }
}

/// Answers requests by path, and keeps what was sent. An answer can be an error to throw.
final class FakeServer: @unchecked Sendable {
    struct Sent { let path: String, body: [String: Any], cancelled: Bool }
    private let lock = NSLock()
    private var log: [Sent] = []
    private let answer: @Sendable (String, [String: Any]) throws -> (Int, Any)
    init(_ answer: @escaping @Sendable (String, [String: Any]) throws -> (Int, Any)) { self.answer = answer }
    var sent: [Sent] { lock.withLock { log } }
    func sent(_ path: String) -> [[String: Any]] { sent.filter { $0.path == path }.map(\.body) }
    var send: Send {
        { [self] r in
            let path = r.url?.path ?? "", body = r.httpBody.flatMap { try? JSONSerialization.jsonObject(with: $0) } as? [String: Any] ?? [:]
            lock.withLock { log.append(Sent(path: path, body: body, cancelled: Task.isCancelled)) }
            let (status, json) = try answer(path, body)
            return (try JSONSerialization.data(withJSONObject: json), status)
        }
    }
}

/// Account.swift: what is said when a key, a sign-out or a provider change does not go through (#354).
final class AccountTests: XCTestCase {
    static let me: [String: Any] = ["signedIn": true, "available": true, "session": ["role": "owner"]]
    static let providers: [String: Any] = ["providers": [["id": "hc", "name": "HiringCafe", "enabled": true]]]

    @MainActor func testAKeyIsSavedOnlyWhenTheKeychainTookIt() async {
        let keys = FakeKeys(), a = Account(keys: keys) { _ in throw URLError(.notConnectedToInternet) }
        XCTAssertFalse(a.saveClaudeKey("  ").ok)
        XCTAssertFalse(a.claudeKeySaved)
        XCTAssertEqual(a.saveClaudeKey(" sk-1 ").note, "Saved.")
        XCTAssertEqual(a.claudeKey, "sk-1")
        keys.refuses = true
        let r = a.saveClaudeKey("sk-2")
        XCTAssertFalse(r.ok)
        XCTAssertEqual(r.note, "The key was not saved: the keychain is locked")
        XCTAssertEqual(a.claudeKey, "sk-1", "the old one is still there")
        XCTAssertTrue(a.claudeKeySaved)
        XCTAssertEqual(a.removeClaudeKey(), "The key was not removed: the keychain is locked")
        XCTAssertTrue(a.claudeKeySaved)
        keys.refuses = false
        XCTAssertEqual(a.removeClaudeKey(), "Removed.")
        XCTAssertNil(a.claudeKey)
        XCTAssertFalse(a.claudeKeySaved)
    }

    @MainActor func testAProviderThatDidNotChangeSaysWhy() async {
        let server = FakeServer { path, _ in
            switch path {
            case "/api/auth/me": return (200, Self.me)
            case "/api/research/providers": return (200, Self.providers)
            case "/api/research/providers/hc/update": return (403, ["error": "admin only"])
            case "/api/research/providers/hc/test": return (200, ["status": "error", "error": "the server answered 502"])
            default: return (404, ["error": "not found"])
            }
        }
        let a = Account(keys: FakeKeys(), send: server.send)
        await a.refresh()
        XCTAssertTrue(a.isAdmin)
        let p = a.providers[0]
        await a.setEnabled(p, false)
        XCTAssertEqual(a.providerNote, "HiringCafe was not turned off: admin only")
        XCTAssertEqual(server.sent("/api/research/providers/hc/update").first?["enabled"] as? Bool, false)
        await a.test(p)
        XCTAssertEqual(a.providerNote, "HiringCafe: the server answered 502")
        await a.signOut()
        XCTAssertTrue(a.signedIn, "the session is still there")
        XCTAssertEqual(a.note, "Could not sign out: not found")
    }

    @MainActor func testAProviderThatAnswersSaysSo() async {
        let server = FakeServer { path, _ in
            path == "/api/auth/me" ? (200, Self.me) : path.hasSuffix("/test") ? (200, ["status": "ok", "toolCount": 3, "ms": 41]) : path.hasSuffix("signout") ? (200, ["ok": true]) : (200, Self.providers)
        }
        let a = Account(keys: FakeKeys(), send: server.send)
        await a.refresh()
        await a.test(a.providers[0])
        XCTAssertEqual(a.providerNote, "HiringCafe: connected, 3 tools.")
        await a.signOut()
        XCTAssertFalse(a.signedIn)
    }
}
