import SwiftUI
import UIKit

struct ContentView: View {
    @ObservedObject var viewModel: ShieldViewModel
    @Environment(\.scenePhase) private var scenePhase
    @State private var showWhitelistSheet = false
    @State private var showSetupGuideSheet = false

    private var masterOn: Bool {
        viewModel.settings.isMasterEnabled
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 20) {
                    masterShieldCard

                    if !viewModel.isContentBlockerEnabledInSafari {
                        safariSetupBanner
                    }

                    statsStrip

                    togglesCard

                    footerActions
                }
                .padding(.horizontal, 18)
                .padding(.vertical, 16)
            }
            .background(Color(red: 0.05, green: 0.08, blue: 0.14).ignoresSafeArea())
            .navigationTitle("StealthShield")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button {
                        showSetupGuideSheet = true
                    } label: {
                        Image(systemName: "questionmark.circle")
                            .foregroundStyle(.secondary)
                    }
                    .accessibilityLabel("Panduan Safari")
                }
            }
            .sheet(isPresented: $showWhitelistSheet) {
                WhitelistView(viewModel: viewModel)
            }
            .sheet(isPresented: $showSetupGuideSheet) {
                SafariSetupGuideView(openSettings: viewModel.openIOSSettings)
            }
            .onChange(of: scenePhase) { newPhase in
                if newPhase == .active {
                    viewModel.refreshAll()
                }
            }
        }
    }

    // MARK: - Master Power Shield Toggle

    private var masterShieldCard: some View {
        VStack(spacing: 16) {
            Button {
                let generator = UIImpactFeedbackGenerator(style: .medium)
                generator.impactOccurred()
                viewModel.updateSettings { $0.isMasterEnabled.toggle() }
            } label: {
                ZStack {
                    Circle()
                        .fill(
                            masterOn
                                ? Color.emeraldAccent.opacity(0.18)
                                : Color.white.opacity(0.06)
                        )
                        .frame(width: 132, height: 132)

                    Circle()
                        .strokeBorder(
                            masterOn ? Color.emeraldAccent : Color.gray.opacity(0.4),
                            lineWidth: 3
                        )
                        .frame(width: 112, height: 112)

                    Image(systemName: masterOn ? "shield.checkered" : "shield.slash")
                        .font(.system(size: 46, weight: .semibold))
                        .foregroundStyle(masterOn ? Color.emeraldAccent : Color.gray)
                }
            }
            .buttonStyle(.plain)
            .accessibilityLabel(masterOn ? "Nonaktifkan StealthShield" : "Aktifkan StealthShield")

            VStack(spacing: 4) {
                Text(masterOn ? "Safari Terlindungi" : "Proteksi Nonaktif")
                    .font(.title3.weight(.bold))
                    .foregroundStyle(.white)

                Text(
                    masterOn
                        ? "Mode Stealth aktif • Blokir new-tab & anti-adblock"
                        : "Ketuk perisai untuk mengaktifkan blokir di Safari"
                )
                .font(.footnote)
                .foregroundStyle(.secondary)
                .multilineTextAlignment(.center)
            }

            if viewModel.isReloadingRules {
                ProgressView()
                    .tint(Color.emeraldAccent)
                    .scaleEffect(0.85)
            } else if let status = viewModel.statusMessage {
                Text(status)
                    .font(.caption2)
                    .foregroundStyle(Color.emeraldAccent.opacity(0.9))
                    .multilineTextAlignment(.center)
            }
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 24)
        .padding(.horizontal, 16)
        .background(cardBackground)
    }

    // MARK: - Safari Setup Warning Banner

    private var safariSetupBanner: some View {
        HStack(alignment: .top, spacing: 12) {
            Image(systemName: "exclamationmark.triangle.fill")
                .foregroundStyle(.yellow)
                .font(.title3)

            VStack(alignment: .leading, spacing: 6) {
                Text("Aktifkan Ekstensi di Safari iPhone")
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(.white)

                Text("Buka Pengaturan → Safari → Ekstensi, lalu aktifkan StealthShield Blocker & StealthShield (Izinkan Semua Situs Web).")
                    .font(.caption)
                    .foregroundStyle(.secondary)

                HStack(spacing: 12) {
                    Button("Panduan Lengkap") {
                        showSetupGuideSheet = true
                    }
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(Color.emeraldAccent)

                    Button("Cek Ulang") {
                        viewModel.refreshSafariState()
                    }
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(.secondary)
                }
                .padding(.top, 2)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(14)
        .background(
            RoundedRectangle(cornerRadius: 16, style: .continuous)
                .fill(Color.yellow.opacity(0.1))
                .overlay(
                    RoundedRectangle(cornerRadius: 16, style: .continuous)
                        .strokeBorder(Color.yellow.opacity(0.35), lineWidth: 1)
                )
        )
    }

    // MARK: - Live Counters Strip

    private var statsStrip: some View {
        HStack(spacing: 10) {
            statTile(value: viewModel.stats.popundersBlocked, label: "New-Tab\nDiblokir")
            statTile(value: viewModel.stats.overlaysKilled, label: "Overlay\nDihapus")
            statTile(value: viewModel.stats.antiAdBlocksDefused, label: "Anti-AdBlock\nDinetralkan")
        }
    }

    private func statTile(value: Int, label: String) -> some View {
        VStack(spacing: 4) {
            Text("\(value)")
                .font(.title3.weight(.bold).monospacedDigit())
                .foregroundStyle(masterOn ? Color.emeraldAccent : .secondary)
            Text(label)
                .font(.caption2)
                .foregroundStyle(.secondary)
                .multilineTextAlignment(.center)
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 12)
        .background(cardBackground)
    }

    // MARK: - Core Feature Toggles

    private var togglesCard: some View {
        VStack(spacing: 0) {
            shieldToggleRow(
                icon: "rectangle.stack.badge.minus",
                title: "Blokir Iklan New-Tab / Popunder",
                subtitle: "Cegah tab iklan terbuka saat tap Play video streaming",
                isOn: Binding(
                    get: { viewModel.settings.blockPopunders },
                    set: { val in viewModel.updateSettings { $0.blockPopunders = val } }
                )
            )

            Divider().background(Color.white.opacity(0.08))

            shieldToggleRow(
                icon: "eye.slash.fill",
                title: "Stealth Anti-AdBlock Bypass",
                subtitle: "Hindari pesan \"Please disable AdBlock\" di website",
                isOn: Binding(
                    get: { viewModel.settings.stealthAntiAdBlock },
                    set: { val in viewModel.updateSettings { $0.stealthAntiAdBlock = val } }
                )
            )

            Divider().background(Color.white.opacity(0.08))

            shieldToggleRow(
                icon: "hand.tap.fill",
                title: "Hapus Overlay Klik Transparan",
                subtitle: "Singkirkan jebakan klik tak terlihat di atas video player",
                isOn: Binding(
                    get: { viewModel.settings.killInvisibleOverlays },
                    set: { val in viewModel.updateSettings { $0.killInvisibleOverlays = val } }
                )
            )

            Divider().background(Color.white.opacity(0.08))

            shieldToggleRow(
                icon: "network.badge.shield.half.filled",
                title: "Blokir Jaringan Iklan & Tracker",
                subtitle: "Filter native WebKit Safari (hemat baterai & kuota)",
                isOn: Binding(
                    get: { viewModel.settings.blockNetworkAds },
                    set: { val in viewModel.updateSettings { $0.blockNetworkAds = val } }
                )
            )
        }
        .padding(.vertical, 6)
        .background(cardBackground)
        .opacity(masterOn ? 1.0 : 0.45)
        .disabled(!masterOn)
    }

    private func shieldToggleRow(
        icon: String,
        title: String,
        subtitle: String,
        isOn: Binding<Bool>
    ) -> some View {
        Toggle(isOn: isOn) {
            HStack(alignment: .center, spacing: 12) {
                Image(systemName: icon)
                    .font(.body.weight(.semibold))
                    .foregroundStyle(Color.emeraldAccent)
                    .frame(width: 28)

                VStack(alignment: .leading, spacing: 2) {
                    Text(title)
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(.white)
                    Text(subtitle)
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }
            }
        }
        .tint(Color.emeraldAccent)
        .padding(.horizontal, 14)
        .padding(.vertical, 12)
    }

    // MARK: - Footer Actions

    private var footerActions: some View {
        VStack(spacing: 10) {
            Button {
                showWhitelistSheet = true
            } label: {
                HStack {
                    Image(systemName: "checkmark.shield")
                        .foregroundStyle(Color.emeraldAccent)
                    Text("Situs Dikecualikan (Whitelist)")
                        .font(.subheadline.weight(.medium))
                        .foregroundStyle(.white)
                    Spacer()
                    Text("\(viewModel.settings.whitelistedDomains.count)")
                        .font(.caption.monospacedDigit())
                        .foregroundStyle(.secondary)
                    Image(systemName: "chevron.right")
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(.secondary)
                }
                .padding(14)
                .background(cardBackground)
            }
            .buttonStyle(.plain)

            Text("Berjalan 100% lokal di Safari bawaan iPhone • Tanpa VPN • Tanpa pelacakan")
                .font(.caption2)
                .foregroundStyle(.secondary)
                .padding(.top, 4)
        }
    }

    private var cardBackground: some View {
        RoundedRectangle(cornerRadius: 18, style: .continuous)
            .fill(Color(red: 0.10, green: 0.14, blue: 0.22))
            .overlay(
                RoundedRectangle(cornerRadius: 18, style: .continuous)
                    .strokeBorder(Color.white.opacity(0.08), lineWidth: 1)
            )
    }
}

private extension Color {
    static let emeraldAccent = Color(red: 0.06, green: 0.73, blue: 0.51)
}

// MARK: - Setup Guide Sheet

struct SafariSetupGuideView: View {
    @Environment(\.dismiss) private var dismiss
    let openSettings: () -> Void

    var body: some View {
        NavigationStack {
            List {
                Section("Langkah Aktivasi di Safari iPhone") {
                    stepRow(number: 1, text: "Buka aplikasi Pengaturan (Settings) di iPhone.")
                    stepRow(number: 2, text: "Gulir ke bawah dan pilih Apps → Safari → Ekstensi (Extensions).")
                    stepRow(number: 3, text: "Aktifkan \"StealthShield Blocker\" (Content Blocker).")
                    stepRow(number: 4, text: "Aktifkan \"StealthShield\" (Web Extension) dan pilih \"Izinkan\" pada Semua Situs Web agar pemblokir new-tab & stealth anti-adblock aktif.")
                    stepRow(number: 5, text: "Selesai! Buka Safari bawaan iPhone dan putar video streaming seperti biasa.")
                }

                Section {
                    Button {
                        openSettings()
                    } label: {
                        Label("Buka Pengaturan iPhone", systemImage: "gear")
                            .font(.body.weight(.semibold))
                    }
                }
            }
            .navigationTitle("Cara Mengaktifkan")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button("Tutup") { dismiss() }
                }
            }
        }
    }

    private func stepRow(number: Int, text: String) -> some View {
        HStack(alignment: .top, spacing: 12) {
            Text("\(number)")
                .font(.caption.weight(.bold))
                .foregroundStyle(.black)
                .frame(width: 22, height: 22)
                .background(Circle().fill(Color.emeraldAccent))
            Text(text)
                .font(.subheadline)
        }
        .padding(.vertical, 4)
    }
}
