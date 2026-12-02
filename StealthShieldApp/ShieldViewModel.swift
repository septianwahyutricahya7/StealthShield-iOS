import Foundation
import SafariServices
import SwiftUI
import UIKit

@MainActor
final class ShieldViewModel: ObservableObject {
    @Published var settings: ShieldSettings
    @Published var stats: ShieldStats
    @Published var isContentBlockerEnabledInSafari: Bool = false
    @Published var isReloadingRules: Bool = false
    @Published var activeRuleCount: Int = 0
    @Published var statusMessage: String?

    private let store = ShieldStore.shared

    init() {
        self.settings = store.loadSettings()
        self.stats = store.loadStats()
        refreshSafariState()
        syncRules(silent: true)
    }

    func refreshAll() {
        settings = store.loadSettings()
        stats = store.loadStats()
        refreshSafariState()
    }

    func refreshSafariState() {
        SFContentBlockerManager.getStateOfContentBlocker(
            withIdentifier: ShieldIdentifiers.contentBlockerBundleID
        ) { [weak self] state, _ in
            Task { @MainActor in
                self?.isContentBlockerEnabledInSafari = state?.isEnabled ?? false
            }
        }
    }

    func updateSettings(_ mutate: (inout ShieldSettings) -> Void) {
        var updated = settings
        mutate(&updated)
        settings = updated
        store.saveSettings(updated)
        syncRules(silent: false)
    }

    func addWhitelistDomain(_ raw: String) -> Bool {
        guard let normalized = ShieldStore.normalizeDomain(raw) else {
            return false
        }
        guard !settings.whitelistedDomains.contains(normalized) else {
            return true
        }
        updateSettings { s in
            s.whitelistedDomains.append(normalized)
            s.whitelistedDomains.sort()
        }
        return true
    }

    func removeWhitelistDomains(at offsets: IndexSet) {
        updateSettings { s in
            s.whitelistedDomains.remove(atOffsets: offsets)
        }
    }

    func resetStats() {
        store.resetStats()
        stats = ShieldStats()
    }

    func syncRules(silent: Bool) {
        isReloadingRules = true
        let current = settings

        Task.detached(priority: .userInitiated) {
            let count = (try? RuleCompiler.shared.compileAndWriteRules(settings: current, bundle: .main)) ?? 0

            await withCheckedContinuation { (continuation: CheckedContinuation<Void, Never>) in
                SFContentBlockerManager.reloadContentBlocker(
                    withIdentifier: ShieldIdentifiers.contentBlockerBundleID
                ) { error in
                    Task { @MainActor [weak self] in
                        guard let self else {
                            continuation.resume()
                            return
                        }
                        self.activeRuleCount = count
                        self.isReloadingRules = false
                        if let error, !silent {
                            self.statusMessage = "Aktifkan StealthShield di Pengaturan → Safari → Ekstensi (\(error.localizedDescription))"
                        } else if !silent {
                            self.statusMessage = current.isMasterEnabled
                                ? "Aturan Safari diperbarui (\(count) filter aktif)"
                                : "Proteksi dijeda sementara"
                        }
                        continuation.resume()
                    }
                }
            }
        }
    }

    func openIOSSettings() {
        guard let url = URL(string: UIApplication.openSettingsURLString) else { return }
        UIApplication.shared.open(url)
    }
}
