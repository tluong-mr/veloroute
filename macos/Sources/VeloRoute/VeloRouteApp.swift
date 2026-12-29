import SwiftUI

@main
struct VeloRouteApp: App {
    var body: some Scene {
        WindowGroup("VeloRoute") {
            ContentView()
                .frame(minWidth: 1024, minHeight: 680)
        }
        .windowStyle(.hiddenTitleBar)
    }
}
