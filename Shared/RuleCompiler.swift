import Foundation

/// Compiles the active Safari Content Blocker JSON into the shared App Group container
/// based on the user's toggle states and whitelisted domains.
public final class RuleCompiler {
    public static let shared = RuleCompiler()

    private init() {}

    /// Minimal valid fallback rule required by Safari (Safari rejects empty JSON arrays `[]`).
    private static let noopRule: [String: Any] = [
        "trigger": [
            "url-filter": "^https?://stealthshield-disabled\\.invalid/.*"
        ],
        "action": [
            "type": "ignore-previous-rules"
        ]
    ]

    /// Rebuilds `compiled-blockerList.json` inside the App Group shared container.
    /// Returns the number of active rules written.
    @discardableResult
    public func compileAndWriteRules(settings: ShieldSettings, bundle: Bundle = .main) throws -> Int {
        guard let targetURL = ShieldStore.shared.compiledBlockerListURL else {
            return 0
        }

        // If master switch or network ad blocking is OFF, write a single harmless no-op rule
        guard settings.isMasterEnabled && settings.blockNetworkAds else {
            let noopData = try JSONSerialization.data(withJSONObject: [Self.noopRule], options: [])
            try noopData.write(to: targetURL, options: .atomic)
            return 0
        }

        // Load curated base rules bundled inside the host app
        var rules = loadBundledRules(bundle: bundle)

        // Filter out cosmetic hiding rules if user wants strictly network blocking
        // (Base rules already avoid generic anti-adblock bait selectors like .adsbox)
        if !settings.blockPopunders {
            rules.removeAll { rule in
                guard let trigger = rule["trigger"] as? [String: Any],
                      let filter = trigger["url-filter"] as? String else {
                    return false
                }
                return filter.contains("popads") || filter.contains("popcash") || filter.contains("popunder")
            }
        }

        // Append per-domain whitelist exceptions using Safari's native ignore-previous-rules action.
        // Using `if-top-url` guarantees that whitelisting a streaming site also permits its subresources.
        let sanitizedDomains = settings.whitelistedDomains.compactMap { ShieldStore.normalizeDomain($0) }
        if !sanitizedDomains.isEmpty {
            let domainPatterns = sanitizedDomains.map { domain -> String in
                let escaped = domain.replacingOccurrences(of: ".", with: "\\.")
                // WebKit Content Blocker DFA-safe ASCII regex (no alternation `|`)
                return "^https?://([^/]*\\.)?\(escaped)"
            }
            let ignoreRule: [String: Any] = [
                "trigger": [
                    "url-filter": ".*",
                    "if-top-url": domainPatterns
                ],
                "action": [
                    "type": "ignore-previous-rules"
                ]
            ]
            rules.append(ignoreRule)
        }

        if rules.isEmpty {
            rules = [Self.noopRule]
        }

        let data = try JSONSerialization.data(withJSONObject: rules, options: [])
        try data.write(to: targetURL, options: .atomic)
        return rules.count
    }

    private func loadBundledRules(bundle: Bundle) -> [[String: Any]] {
        guard let url = bundle.url(forResource: "blockerList", withExtension: "json"),
              let data = try? Data(contentsOf: url),
              let parsed = try? JSONSerialization.jsonObject(with: data) as? [[String: Any]] else {
            return []
        }
        return parsed
    }
}
