import SwiftUI

@main
struct StealthShieldApp: App {
    @StateObject private var viewModel = ShieldViewModel()

    var body: some Scene {
        WindowGroup {
            ContentView(viewModel: viewModel)
                .preferredColorScheme(.dark)
        }
    }
}
