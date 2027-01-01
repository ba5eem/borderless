import Foundation

/// What is saved on this phone, read so that nothing is lost (#384). Each part is read on its own: a
/// part an older build did not have gets its default, and a part that cannot be read does not take
/// the rest with it. When anything could not be read, the saved bytes are copied to a place of
/// their own before the app saves again, and the person is told.
enum Saved {
    /// The parts that could not be read, gathered while decoding.
    final class Losses { var parts: [String] = [] }
    static let losses = CodingUserInfoKey(rawValue: "losses")!

    /// The saved value, or nil with none; `lost` when some or all of it could not be read.
    static func read<T: Decodable>(_ type: T.Type, _ key: String, _ defaults: UserDefaults, now: Date = Date()) -> (value: T?, lost: Bool) {
        guard let data = defaults.data(forKey: key) else { return (nil, false) }
        let losses = Losses(), decoder = JSONDecoder()
        decoder.userInfo[Self.losses] = losses
        let value = try? decoder.decode(T.self, from: data)
        if value != nil && losses.parts.isEmpty { return (value, false) }
        keepAside(data, key, defaults, now: now)
        return (value, true)
    }

    private static let index = "unreadable"
    /// Under a name of its own each time, so a later loss never replaces an earlier copy.
    private static func keepAside(_ data: Data, _ key: String, _ defaults: UserDefaults, now: Date) {
        var names = defaults.stringArray(forKey: index) ?? []
        if names.contains(where: { defaults.data(forKey: $0) == data }) { return }
        let base = "\(key).unreadable.\(Int(now.timeIntervalSince1970))"
        var name = base, n = 1
        while names.contains(name) { n += 1; name = "\(base).\(n)" }
        defaults.set(data, forKey: name)
        names.append(name)
        defaults.set(names, forKey: index)
    }
    /// The copies kept aside, as text to look through or send on.
    static func kept(_ defaults: UserDefaults) -> [String] {
        (defaults.stringArray(forKey: index) ?? []).compactMap { n in defaults.data(forKey: n).map { "\(n):\n" + String(decoding: $0, as: UTF8.self) } }
    }
    static func dropKept(_ defaults: UserDefaults) {
        for n in defaults.stringArray(forKey: index) ?? [] { defaults.removeObject(forKey: n) }
        defaults.removeObject(forKey: index)
    }
}

extension KeyedDecodingContainer {
    /// This part of the saved data, its default when there is none, and noted when it cannot be read.
    func saved<T: Decodable>(_ key: Key, _ fallback: T, _ d: Decoder) -> T {
        do { return try decodeIfPresent(T.self, forKey: key) ?? fallback } catch {
            (d.userInfo[Saved.losses] as? Saved.Losses)?.parts.append(key.stringValue)
            return fallback
        }
    }
}

/// Which of a cache's entries were used last, so it can drop the ones not used for longest (#354).
struct Recency<Key: Hashable> {
    private var order: [Key] = []
    mutating func use(_ keys: [Key]) {
        let now = Set(keys)
        order.removeAll(where: now.contains)
        order += keys
    }
    /// The entries over the limit, oldest first, leaving those just used however many they are.
    mutating func drop(over limit: Int, keeping: [Key]) -> [Key] {
        let keep = Set(keeping), n = order.count - limit
        guard n > 0 else { return [] }
        let out = Set(order.filter { !keep.contains($0) }.prefix(n))
        order.removeAll(where: out.contains)
        return Array(out)
    }
}
