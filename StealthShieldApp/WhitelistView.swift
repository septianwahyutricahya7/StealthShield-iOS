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
                        TextField("example.com", text: $domainInput)
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                            .keyboardType(.URL)
                            .submitLabel(.done)
                            .onSubmit(addDomain)

                        Button("Tambah", action: addDomain)
                            .font(.subheadline.weight(.semibold))
                            .disabled(domainInput.trimmingCharacters(in: .whitespaces).isEmpty)
                    }
                }

                Section {
                    if viewModel.settings.whitelistedDomains.isEmpty {
                        Text("Kosong")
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
