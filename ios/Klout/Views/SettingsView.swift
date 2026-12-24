import SwiftUI

struct SettingsView: View {
    @Environment(\.openURL) private var openURL
    @State private var notify = RankNotifier.isEnabled
    @State private var blocked = false

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    Toggle("Ranking changes", isOn: $notify)
                } header: { Text("Notifications") } footer: {
                    Text("Klout checks Google once a day, or every 3 hours for keywords you switch to that. iOS decides when the app may look for news in the background, so alerts can arrive a few hours later.")
                }
                Section("About") {
                    LabeledContent("Version", value: Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "1.0")
                }
            }
            .scrollContentBackground(.hidden)
            .background(Theme.background)
            .navigationTitle("Settings")
            .onChange(of: notify) { _, on in
                guard on != RankNotifier.isEnabled else { return }
                if on {
                    Task { if await !RankNotifier.enable() { notify = false; blocked = true } }
                } else { RankNotifier.disable() }
            }
            .alert("Notifications are off", isPresented: $blocked) {
                Button("Open Settings") { if let url = URL(string: UIApplication.openNotificationSettingsURLString) { openURL(url) } }
                Button("Not now", role: .cancel) {}
            } message: { Text("Allow notifications for Klout in Settings to hear about ranking changes.") }
        }
    }
}
