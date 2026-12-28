import SwiftUI

struct SettingsView: View {
    @Environment(\.openURL) private var openURL
    @Environment(AppModel.self) private var model
    @State private var blocked = false
    @State private var error: String?

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 10) {
                VStack(spacing: 0) {
                    CardHeader(title: "Rankings")
                    VStack(spacing: 0) {
                        Toggle(isOn: Binding { model.autoCheck ?? true } set: { setAuto($0) }) { Text("Check every 24 hours") }
                            .toggleStyle(SwitchRow(icon: "clock.arrow.circlepath", color: Theme.people, detail: "All keywords, even with the app closed"))
                            .disabled(model.autoCheck == nil)
                            .accessibilityIdentifier("autoCheck")
                        Toggle(isOn: Binding { model.notifying } set: { setNotify($0) }) { Text("Notify me of changes") }
                            .toggleStyle(SwitchRow(icon: "bell.fill", color: Theme.people, detail: "When a position goes up or down"))
                            .accessibilityIdentifier("notify")
                    }
                    .padding(.vertical, 4)
                    CardFooter { Text("iOS decides when the app may look for changes in the background, so a notification can arrive a few hours late. Keywords on 3-hour checks keep going either way.") }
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
        .task { await model.loadCheckSettings() }
        .errorAlert($error)
        .alert("Notifications are off", isPresented: $blocked) {
            Button("Open Settings") { if let url = URL(string: UIApplication.openNotificationSettingsURLString) { openURL(url) } }
            Button("Not now", role: .cancel) {}
        } message: { Text("Allow notifications for Klout in Settings to hear about ranking changes.") }
    }
    /// Checking is worth little if you don't hear about it, so this asks for both.
    private func setAuto(_ on: Bool) {
        Task {
            do { try await model.setAutoCheck(on) } catch { self.error = AppModel.text(error); return }
            if on, !model.notifying { blocked = await !model.setNotifying(true) }
        }
    }

    private func setNotify(_ on: Bool) {
        Task { blocked = await !model.setNotifying(on) }
    }
}
