import SwiftUI
import UserNotifications

@main
struct KloutApp: App {
    @State private var model = AppModel()
    @Environment(\.scenePhase) private var scenePhase
    private let notifications = NotificationHandler()

    init() { UNUserNotificationCenter.current().delegate = notifications }

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(model)
                .tint(Theme.people)
        }
        .onChange(of: scenePhase) { _, phase in
            if phase == .background { RankNotifier.schedule() }
        }
        .backgroundTask(.appRefresh(Config.rankTask)) { await RankNotifier.refresh() }
    }
}

/// Opens Activity when a notification is tapped.
final class NotificationHandler: NSObject, UNUserNotificationCenterDelegate {
    static let opened = Notification.Name("openRankings")

    func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse,
                                withCompletionHandler done: @escaping () -> Void) {
        DispatchQueue.main.async {
            UserDefaults.standard.set(AppTab.activity.rawValue, forKey: "tab")
            NotificationCenter.default.post(name: Self.opened, object: nil)
            done()
        }
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification,
                                withCompletionHandler done: @escaping (UNNotificationPresentationOptions) -> Void) {
        done([.banner, .sound])
    }
}
