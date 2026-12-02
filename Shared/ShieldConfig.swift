import Foundation

/// Central identifiers shared across the iOS Host App, Content Blocker Extension,
/// and Safari Web Extension. Keep these aligned with project.yml and entitlements.
public enum ShieldIdentifiers {
    public static let appGroupID = "group.com.stealthshield.app"
    public static let contentBlockerBundleID = "com.stealthshield.app.ContentBlocker"
    public static let webExtensionBundleID = "com.stealthshield.app.WebExtension"
    public static let compiledBlockerFileName = "compiled-blockerList.json"
    public static let settingsStorageKey = "stealthshield.settings.v1"
    public static let statsStorageKey = "stealthshield.stats.v1"
}

/// Persistent user configuration synchronized via App Group UserDefaults.
public struct ShieldSettings: Codable, Equatable {
    /// Master kill switch for all blocking modules.
    public var isMasterEnabled: Bool

    /// Blocks new-tab / popunder redirects when pressing Play on video streaming sites.
    public var blockPopunders: Bool

    /// Hides the presence of the adblocker from anti-adblock scripts (bait spoofing, IMA stub, fake WindowProxy).
    public var stealthAntiAdBlock: Bool

    /// Blocks ad networks, trackers, and popunder script hosts via native WebKit Content Blocker.
    public var blockNetworkAds: Bool

    /// Removes invisible click-trap overlays layered on top of video players.
    public var killInvisibleOverlays: Bool

    /// Domains where StealthShield is paused (normalized lowercase hostnames without scheme).
    public var whitelistedDomains: [String]

    /// Revision number incremented on every mutation so extensions detect changes quickly.
    public var revision: Int

    public init(
        isMasterEnabled: Bool = true,
        blockPopunders: Bool = true,
        stealthAntiAdBlock: Bool = true,
        blockNetworkAds: Bool = true,
        killInvisibleOverlays: Bool = true,
        whitelistedDomains: [String] = [],
        revision: Int = 1
    ) {
        self.isMasterEnabled = isMasterEnabled
        self.blockPopunders = blockPopunders
        self.stealthAntiAdBlock = stealthAntiAdBlock
        self.blockNetworkAds = blockNetworkAds
        self.killInvisibleOverlays = killInvisibleOverlays
        self.whitelistedDomains = whitelistedDomains
        self.revision = revision
    }

    public static let `default` = ShieldSettings()

    /// Converts settings into a JSON dictionary compatible with Safari Web Extension native messaging.
    public func toDictionary() -> [String: Any] {
        return [
            "isMasterEnabled": isMasterEnabled,
            "blockPopunders": blockPopunders,
            "stealthAntiAdBlock": stealthAntiAdBlock,
            "blockNetworkAds": blockNetworkAds,
            "killInvisibleOverlays": killInvisibleOverlays,
            "whitelistedDomains": whitelistedDomains,
            "revision": revision
        ]
    }
}

/// Lightweight privacy-respecting counters (stored strictly on-device in App Group).
public struct ShieldStats: Codable, Equatable {
    public var popundersBlocked: Int
    public var overlaysKilled: Int
    public var antiAdBlocksDefused: Int

    public init(
        popundersBlocked: Int = 0,
        overlaysKilled: Int = 0,
        antiAdBlocksDefused: Int = 0
    ) {
        self.popundersBlocked = popundersBlocked
        self.overlaysKilled = overlaysKilled
        self.antiAdBlocksDefused = antiAdBlocksDefused
    }

    public var totalProtectedEvents: Int {
        popundersBlocked + overlaysKilled + antiAdBlocksDefused
    }
}

/// Shared App Group storage helper used by the host app and both Safari extensions.
public final class ShieldStore {
    public static let shared = ShieldStore()

    private let defaults: UserDefaults
    private let encoder = JSONEncoder()
    private let decoder = JSONDecoder()

    public init(suiteName: String = ShieldIdentifiers.appGroupID) {
        self.defaults = UserDefaults(suiteName: suiteName) ?? .standard
    }

    public var sharedContainerURL: URL? {
        FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: ShieldIdentifiers.appGroupID)
    }

    public var compiledBlockerListURL: URL? {
        sharedContainerURL?.appendingPathComponent(ShieldIdentifiers.compiledBlockerFileName)
    }

    public func loadSettings() -> ShieldSettings {
        guard let data = defaults.data(forKey: ShieldIdentifiers.settingsStorageKey),
              let settings = try? decoder.decode(ShieldSettings.self, from: data) else {
            return .default
        }
        return settings
    }

    public func saveSettings(_ settings: ShieldSettings) {
        var next = settings
        next.revision += 1
        if let data = try? encoder.encode(next) {
            defaults.set(data, forKey: ShieldIdentifiers.settingsStorageKey)
            defaults.synchronize()
        }
    }

    public func loadStats() -> ShieldStats {
        guard let data = defaults.data(forKey: ShieldIdentifiers.statsStorageKey),
              let stats = try? decoder.decode(ShieldStats.self, from: data) else {
            return ShieldStats()
        }
        return stats
    }

    public func incrementStats(popunders: Int = 0, overlays: Int = 0, antiAdBlocks: Int = 0) {
        var current = loadStats()
        current.popundersBlocked += max(0, popunders)
        current.overlaysKilled += max(0, overlays)
        current.antiAdBlocksDefused += max(0, antiAdBlocks)
        if let data = try? encoder.encode(current) {
            defaults.set(data, forKey: ShieldIdentifiers.statsStorageKey)
            defaults.synchronize()
        }
    }

    public func resetStats() {
        if let data = try? encoder.encode(ShieldStats()) {
            defaults.set(data, forKey: ShieldIdentifiers.statsStorageKey)
            defaults.synchronize()
        }
    }

    public static func normalizeDomain(_ raw: String) -> String? {
        let trimmed = raw
            .trimmingCharacters(in: .whitespacesAndNewlines)
            .lowercased()
            .replacingOccurrences(of: "https://", with: "")
            .replacingOccurrences(of: "http://", with: "")

        guard !trimmed.isEmpty else { return nil }
        let host = trimmed.split(separator: "/").first.map(String.init) ?? trimmed
        let clean = host.hasPrefix("www.") ? String(host.dropFirst(4)) : host

        // Require at least one dot and safe hostname characters
        let allowed = CharacterSet(charactersIn: "abcdefghijklmnopqrstuvwxyz0123456789.-")
        guard clean.contains("."),
              clean.unicodeScalars.allSatisfy({ allowed.contains($0) }),
              !clean.hasPrefix("."),
              !clean.hasSuffix(".") else {
            return nil
        }
        return clean
    }
}
