import Foundation

/// Native Safari Content Blocker Extension handler.
/// Loads dynamically compiled rules from the shared App Group container so toggles
/// in the main iOS app take effect immediately after `SFContentBlockerManager.reloadContentBlocker`.
final class ContentBlockerRequestHandler: NSObject, NSExtensionRequestHandling {
    func beginRequest(with context: NSExtensionContext) {
        let attachment: NSItemProvider?

        if let compiledURL = ShieldStore.shared.compiledBlockerListURL,
           FileManager.default.fileExists(atPath: compiledURL.path) {
            attachment = NSItemProvider(contentsOf: compiledURL)
        } else if let bundledURL = Bundle.main.url(forResource: "blockerList", withExtension: "json") {
            attachment = NSItemProvider(contentsOf: bundledURL)
        } else {
            attachment = nil
        }

        let item = NSExtensionItem()
        if let attachment {
            item.attachments = [attachment]
        }
        context.completeRequest(returningItems: [item], completionHandler: nil)
    }
}
