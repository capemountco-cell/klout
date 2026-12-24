import SwiftUI

struct SettingsView: View {
    @Environment(\.openURL) private var openURL
    @State private var notify = RankNotifier.isEnabled
    @State private var blocked = false
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                HStack {
                    Headline("Settings")
                    Spacer(minLength: 12)
                    CircleButton(icon: "xmark", label: "Close") { dismiss() }
                }
                VStack(alignment: .leading, spacing: 8) {
                    Toggle(isOn: $notify) {
                        Text("Ranking changes").font(.title3.weight(.semibold)).foregroundStyle(Theme.ink)
                    }
                    .toggleStyle(RowToggle())
                    .accessibilityIdentifier("notify")
                    Text("A notification when your Google position moves. iOS decides when the app may look for news in the background, so it can arrive a few hours later.")
                        .font(.callout).foregroundStyle(Theme.secondary)
                }
                .panel()
                VStack(alignment: .leading, spacing: 8) {
                    SectionTitle("Your data")
                    Text("There's no account or password. Your workspace belongs to this iPhone, so it can't be opened on another device or recovered if the phone is lost or erased.")
                        .font(.callout).foregroundStyle(Theme.secondary)
                }
                .panel()
                LabeledRow(label: "Version", value: Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "1.0")
                    .padding(.horizontal, 20)
                    .panel(padding: 0)
            }
            .padding(Theme.gutter).padding(.top, 12)
        }
        .background(Theme.sheet)
        .presentationDragIndicator(.visible).presentationCornerRadius(28)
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
