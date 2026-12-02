import SwiftUI
import UIKit

struct ContentView: View {
    @ObservedObject var viewModel: ShieldViewModel
    @Environment(\.scenePhase) private var scenePhase
    @State private var showWhitelistSheet = false

    private var masterOn: Bool {
        viewModel.settings.isMasterEnabled
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 16) {
                    masterShieldCard
                    statsStrip
                    togglesCard
                    whitelistRow
                }
                .padding(.horizontal, 18)
                .padding(.vertical, 16)
            }
            .background(Color(red: 0.05, green: 0.08, blue: 0.14).ignoresSafeArea())
            .navigationTitle("StealthShield")
            .navigationBarTitleDisplayMode(.inline)
            .sheet(isPresented: $showWhitelistSheet) {
                WhitelistView(viewModel: viewModel)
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
        VStack(spacing: 14) {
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
            .accessibilityLabel(masterOn ? "Nonaktifkan" : "Aktifkan")

            Text(masterOn ? "Aktif" : "Nonaktif")
                .font(.title3.weight(.bold))
                .foregroundStyle(masterOn ? Color.emeraldAccent : .secondary)

            if viewModel.isReloadingRules {
                ProgressView()
                    .tint(Color.emeraldAccent)
                    .scaleEffect(0.8)
            }
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 24)
        .padding(.horizontal, 16)
        .background(cardBackground)
    }

    // MARK: - Live Counters Strip

    private var statsStrip: some View {
        HStack(spacing: 10) {
            statTile(value: viewModel.stats.popundersBlocked, label: "Popunder")
            statTile(value: viewModel.stats.overlaysKilled, label: "Overlay")
            statTile(value: viewModel.stats.antiAdBlocksDefused, label: "Stealth")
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
                title: "Popunder",
                isOn: Binding(
                    get: { viewModel.settings.blockPopunders },
                    set: { val in viewModel.updateSettings { $0.blockPopunders = val } }
                )
            )

            Divider().background(Color.white.opacity(0.08))

            shieldToggleRow(
                icon: "eye.slash.fill",
                title: "Anti-AdBlock",
                isOn: Binding(
                    get: { viewModel.settings.stealthAntiAdBlock },
                    set: { val in viewModel.updateSettings { $0.stealthAntiAdBlock = val } }
                )
            )

            Divider().background(Color.white.opacity(0.08))

            shieldToggleRow(
                icon: "hand.tap.fill",
                title: "Overlay",
                isOn: Binding(
                    get: { viewModel.settings.killInvisibleOverlays },
                    set: { val in viewModel.updateSettings { $0.killInvisibleOverlays = val } }
                )
            )

            Divider().background(Color.white.opacity(0.08))

            shieldToggleRow(
                icon: "network.badge.shield.half.filled",
                title: "Filter Iklan",
                isOn: Binding(
                    get: { viewModel.settings.blockNetworkAds },
                    set: { val in viewModel.updateSettings { $0.blockNetworkAds = val } }
                )
            )
        }
        .padding(.vertical, 4)
        .background(cardBackground)
        .opacity(masterOn ? 1.0 : 0.45)
        .disabled(!masterOn)
    }

    private func shieldToggleRow(
        icon: String,
        title: String,
        isOn: Binding<Bool>
    ) -> some View {
        Toggle(isOn: isOn) {
            HStack(alignment: .center, spacing: 12) {
                Image(systemName: icon)
                    .font(.body.weight(.semibold))
                    .foregroundStyle(Color.emeraldAccent)
                    .frame(width: 26)

                Text(title)
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(.white)
            }
        }
        .tint(Color.emeraldAccent)
        .padding(.horizontal, 14)
        .padding(.vertical, 12)
    }

    // MARK: - Whitelist Action

    private var whitelistRow: some View {
        Button {
            showWhitelistSheet = true
        } label: {
            HStack {
                Image(systemName: "checkmark.shield")
                    .foregroundStyle(Color.emeraldAccent)
                Text("Whitelist")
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
