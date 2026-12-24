import SwiftUI

struct SettingsView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.openURL) private var openURL
    @State private var sheet: AccessSheet.Mode?
    @State private var confirming = false
    @State private var notify = RankNotifier.isEnabled
    @State private var blocked = false

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    LabeledContent("Workspace", value: model.handle ?? "This iPhone only")
                    Button(model.handle == nil ? "Save with a handle and PIN" : "Change handle or PIN") { sheet = .save }
                    Button("Open another workspace") { if model.handle == nil, !model.sites.isEmpty { confirming = true } else { sheet = .open } }
                } header: { Text("Access") } footer: {
                    Text(model.handle == nil
                        ? "No account needed. Save a handle and PIN if you want to open this workspace on another device or get it back later."
                        : "Use this handle and your PIN to open the workspace on another device.")
                }
                Section {
                    Toggle("Ranking changes", isOn: $notify)
                } header: { Text("Notifications") } footer: {
                    Text("Klout checks Google once a day. iOS decides when the app may look for news in the background, so alerts can arrive a few hours later.")
                }
                Section("About") {
                    LabeledContent("Version", value: Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "1.0")
                }
            }
            .scrollContentBackground(.hidden)
            .background(Theme.background)
            .navigationTitle("Settings")
            .sheet(item: $sheet) { AccessSheet(mode: $0) }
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
            .confirmationDialog("Leave this workspace?", isPresented: $confirming, titleVisibility: .visible) {
                Button("Save it first") { sheet = .save }
                Button("Leave without saving", role: .destructive) { sheet = .open }
            } message: { Text("It has no handle and PIN, so you won't be able to open it again.") }
        }
    }
}

struct AccessSheet: View {
    enum Mode: Identifiable { case save, open; var id: Self { self } }
    let mode: Mode
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var handle = ""
    @State private var pin = ""
    @State private var busy = false
    @State private var error: String?

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    TextField("Handle", text: $handle)
                        .textInputAutocapitalization(.never).autocorrectionDisabled().accessibilityIdentifier("handle")
                    SecureField("6-digit PIN", text: $pin)
                        // A password type makes iOS cover the field with "Use Strong Password?".
                        .keyboardType(.numberPad).textContentType(.oneTimeCode).accessibilityIdentifier("pin")
                        .onChange(of: pin) { _, v in pin = String(v.filter(\.isNumber).prefix(6)) }
                } footer: {
                    Text(mode == .save ? "3–32 letters, numbers or hyphens. There's no email on file, so a forgotten PIN can't be reset."
                                       : "Enter the handle and PIN you saved on your other device.")
                }
                Button { submit() } label: { if busy { ProgressView().tint(Theme.onInk) } else { Text(mode == .save ? "Save" : "Open workspace") } }
                    .buttonStyle(PrimaryButton()).listRowInsets(EdgeInsets()).listRowBackground(Color.clear)
                    .disabled(busy || !Access.isValidHandle(handle) || !Access.isValidPin(pin))
                    .accessibilityIdentifier("submitAccess")
            }
            .navigationTitle(mode == .save ? "Handle and PIN" : "Open workspace").navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } } }
            .onAppear { if mode == .save, handle.isEmpty { handle = model.handle ?? "" } }
            .errorAlert($error)
            .interactiveDismissDisabled(busy)
        }
    }

    private func submit() {
        busy = true
        Task {
            defer { busy = false }
            do {
                if mode == .save { try await model.saveAccess(handle: handle, pin: pin) } else { try await model.openWorkspace(handle: handle, pin: pin) }
                dismiss()
            } catch { self.error = AppModel.text(error) }
        }
    }
}
