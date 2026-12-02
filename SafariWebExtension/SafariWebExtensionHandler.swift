import Foundation
import SafariServices

/// Native messaging handler bridging Safari Web Extension JS (`background.js`)
/// with the iOS Host App's shared App Group storage and Content Blocker reloader.
final class SafariWebExtensionHandler: NSObject, NSExtensionRequestHandling {
    func beginRequest(with context: NSExtensionContext) {
        let request = context.inputItems.first as? NSExtensionItem
        let message: [String: Any]?

        if #available(iOS 15.0, *) {
            message = request?.userInfo?[SFExtensionMessageKey] as? [String: Any]
        } else {
            message = request?.userInfo?["message"] as? [String: Any]
        }

        let action = message?["action"] as? String ?? "getSettings"
        let responsePayload = handleAction(action, payload: message ?? [:])

        let response = NSExtensionItem()
        if #available(iOS 15.0, *) {
            response.userInfo = [SFExtensionMessageKey: responsePayload]
        } else {
            response.userInfo = ["message": responsePayload]
        }
        context.completeRequest(returningItems: [response], completionHandler: nil)
    }

    private func handleAction(_ action: String, payload: [String: Any]) -> [String: Any] {
        let store = ShieldStore.shared

        switch action {
        case "getSettings":
            let settings = store.loadSettings()
            let stats = store.loadStats()
            return [
                "ok": true,
                "settings": settings.toDictionary(),
                "stats": [
                    "popundersBlocked": stats.popundersBlocked,
                    "overlaysKilled": stats.overlaysKilled,
                    "antiAdBlocksDefused": stats.antiAdBlocksDefused
                ]
            ]

        case "toggleMaster":
            var settings = store.loadSettings()
            if let enabled = payload["enabled"] as? Bool {
                settings.isMasterEnabled = enabled
            } else {
                settings.isMasterEnabled.toggle()
            }
            store.saveSettings(settings)
            let updated = store.loadSettings()
            try? RuleCompiler.shared.compileAndWriteRules(settings: updated, bundle: .main)
            reloadContentBlockerAsync()
            return [
                "ok": true,
                "settings": updated.toDictionary()
            ]

        case "toggleSiteWhitelist":
            guard let rawDomain = payload["domain"] as? String,
                  let domain = ShieldStore.normalizeDomain(rawDomain) else {
                return ["ok": false, "error": "invalid_domain"]
            }
            var settings = store.loadSettings()
            if let idx = settings.whitelistedDomains.firstIndex(of: domain) {
                settings.whitelistedDomains.remove(at: idx)
            } else {
                settings.whitelistedDomains.append(domain)
                settings.whitelistedDomains.sort()
            }
            store.saveSettings(settings)
            let updated = store.loadSettings()
            try? RuleCompiler.shared.compileAndWriteRules(settings: updated, bundle: .main)
            reloadContentBlockerAsync()
            return [
                "ok": true,
                "settings": updated.toDictionary()
            ]

        case "reportBlocked":
            let popunders = payload["popunders"] as? Int ?? 0
            let overlays = payload["overlays"] as? Int ?? 0
            let antiAdBlocks = payload["antiAdBlocks"] as? Int ?? 0
            store.incrementStats(popunders: popunders, overlays: overlays, antiAdBlocks: antiAdBlocks)
            let stats = store.loadStats()
            return [
                "ok": true,
                "stats": [
                    "popundersBlocked": stats.popundersBlocked,
                    "overlaysKilled": stats.overlaysKilled,
                    "antiAdBlocksDefused": stats.antiAdBlocksDefused
                ]
            ]

        default:
            return ["ok": false, "error": "unknown_action"]
        }
    }

    private func reloadContentBlockerAsync() {
        SFContentBlockerManager.reloadContentBlocker(withIdentifier: ShieldIdentifiers.contentBlockerBundleID) { _ in }
    }
}
