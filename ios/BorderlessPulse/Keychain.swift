import Foundation
import Security

/// A small Keychain wrapper for one generic password per name, kept on this device only.
struct Keychain: SecretStore {
    struct Failed: LocalizedError {
        let status: OSStatus
        var errorDescription: String? { (SecCopyErrorMessageString(status, nil) as String?) ?? "Keychain error \(status)" }
    }
    private func query(_ name: String) -> [String: Any] {
        [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: "borderless", kSecAttrAccount as String: name]
    }
    /// Changes the saved value in place, so a write that fails leaves the old one (#354).
    func set(_ name: String, _ value: String) throws {
        let item: [String: Any] = [kSecValueData as String: Data(value.utf8), kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly]
        var status = SecItemUpdate(query(name) as CFDictionary, item as CFDictionary)
        if status == errSecItemNotFound { status = SecItemAdd(query(name).merging(item) { $1 } as CFDictionary, nil) }
        if status != errSecSuccess { throw Failed(status: status) }
    }
    func get(_ name: String) -> String? {
        var q = query(name)
        q[kSecReturnData as String] = true
        q[kSecMatchLimit as String] = kSecMatchLimitOne
        var out: AnyObject?
        guard SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess, let d = out as? Data else { return nil }
        return String(data: d, encoding: .utf8)
    }
    func delete(_ name: String) throws {
        let status = SecItemDelete(query(name) as CFDictionary)
        if status != errSecSuccess && status != errSecItemNotFound { throw Failed(status: status) }
    }
}
