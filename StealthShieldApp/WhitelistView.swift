import SwiftUI

struct WhitelistView: View {
    @ObservedObject var viewModel: ShieldViewModel
    @Environment(\.dismiss) private var dismiss
    @State private var domainInput = ""
    @State private var showInvalidAlert = false

    var body: some View {
        NavigationStack {
            List {
                Section {
                    HStack {
                        TextField("contoh: situsfavorit.com", text: $domainInput)
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                            .keyboardType(.URL)
                            .submitLabel(.done)
                            .onSubmit(addDomain)

                        Button("Tambah", action: addDomain)
                            .font(.subheadline.weight(.semibold))
                            .disabled(domainInput.trimmingCharacters(in: .whitespaces).isEmpty)
                    }
                } footer: {
                    Text("StealthShield akan dijeda sementara saat Anda mengunjungi domain di daftar ini.")
                }

                Section("Domain Dikecualikan") {
                    if viewModel.settings.whitelistedDomains.isEmpty {
                        Text("Belum ada situs dikecualikan.")
                            .foregroundStyle(.secondary)
                    } else {
                        ForEach(viewModel.settings.whitelistedDomains, id: \.self) { domain in
                            Text(domain)
                                .font(.body.monospaced())
                        }
                        .onDelete(perform: viewModel.removeWhitelistDomains)
                    }
                }
            }
            .navigationTitle("Whitelist")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button("Selesai") { dismiss() }
                }
            }
            .alert("Domain tidak valid", isPresented: $showInvalidAlert) {
                Button("OK", role: .cancel) {}
            } message: {
                Text("Masukkan nama domain yang benar, misalnya example.com")
            }
        }
    }

    private func addDomain() {
        if viewModel.addWhitelistDomain(domainInput) {
            domainInput = ""
        } else {
            showInvalidAlert = true
        }
    }
}
