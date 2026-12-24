import Foundation
import Security

/// Codable values in the device keychain, readable after first unlock so
/// background refresh works while the phone is locked.
enum Keychain {
    private static func query(_ key: String) -> [String: Any] {
        [kSecClass as String: kSecClassGenericPassword,
         kSecAttrService as String: "site.klout.app",
         kSecAttrAccount as String: key]
    }

    static func load<T: Decodable>(_ key: String) -> T? {
        var q = query(key)
        q[kSecReturnData as String] = true
        var out: AnyObject?
        guard SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess, let data = out as? Data else { return nil }
        return try? JSONDecoder().decode(T.self, from: data)
    }

    @discardableResult
    static func save<T: Encodable>(_ value: T, for key: String) -> Bool {
        guard let data = try? JSONEncoder().encode(value) else { return false }
        let attributes: [String: Any] = [kSecValueData as String: data,
                                         kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly]
        let status = SecItemUpdate(query(key) as CFDictionary, attributes as CFDictionary)
        if status == errSecSuccess { return true }
        return SecItemAdd(query(key).merging(attributes) { $1 } as CFDictionary, nil) == errSecSuccess
    }

    static func delete(_ key: String) { SecItemDelete(query(key) as CFDictionary) }
}

/// Last known data, so the app opens with figures instead of a spinner.
enum DiskCache {
    private static let folder: URL = {
        let url = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("cache")
        try? FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
        return url
    }()

    static func load<T: Decodable>(_ key: String) -> T? {
        guard let data = try? Data(contentsOf: folder.appendingPathComponent(key + ".json")) else { return nil }
        return try? JSONDecoder.klout.decode(T.self, from: data)
    }

    static func save<T: Encodable>(_ value: T, for key: String) {
        guard let data = try? JSONEncoder.klout.encode(value) else { return }
        try? data.write(to: folder.appendingPathComponent(key + ".json"), options: .atomic)
    }

    static func clear() {
        for file in (try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil)) ?? [] {
            try? FileManager.default.removeItem(at: file)
        }
    }
}
