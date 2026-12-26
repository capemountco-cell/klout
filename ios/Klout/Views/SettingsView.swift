import SwiftUI

struct SettingsView: View {
    @Environment(\.openURL) private var openURL
    @State private var notify = RankNotifier.isEnabled
    @State private var blocked = false

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 10) {
                VStack(spacing: 0) {
                    Toggle(isOn: $notify) { Text("Ranking changes") }
                        .toggleStyle(SwitchRow(icon: "bell.fill", color: Theme.people, detail: "Notify me when a position moves"))
                        .accessibilityIdentifier("notify")
                        .padding(.vertical, 4)
                    CardFooter { Text("iOS decides when the app may check in the background, so it can arrive a few hours late.") }
                }
                .panel(padding: 0)
                VStack(alignment: .leading, spacing: 0) {
                    CardHeader(title: "Your data")
                    Text("There's no account or password. Your workspace belongs to this iPhone, so it can't be opened on another device or recovered if the phone is lost or erased.")
                        .font(.subheadline).foregroundStyle(Theme.secondary).padding(14)
                    CardFooter {
                        Text("Version")
                        Spacer()
                        Text(Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "1.0")
                    }
                }
                .panel(padding: 0)
            }
            .padding(.horizontal, Theme.gutter).padding(.top, 6)
        }
        .safeAreaInset(edge: .top, spacing: 0) { SheetBar(title: "Settings", leave: "Close") { EmptyView() } }
        .background(Theme.sheet)
        .presentationCornerRadius(18)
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
