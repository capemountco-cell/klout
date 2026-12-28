import BackgroundTasks
import Foundation
import UserNotifications

/// Turns new ranking alerts into notifications. The server checks Google once a
/// day; iOS wakes the app now and then to look for changes and post them here.
/// This works without Apple's push service, which a sideloaded app can't use.
enum RankNotifier {
    private static let enabledKey = "rankNotifications"
    private static let seenKey = "lastRankAlert"

    static var isEnabled: Bool { UserDefaults.standard.bool(forKey: enabledKey) }

    /// On here, and not blocked in iOS Settings since.
    static func isActive() async -> Bool {
        guard isEnabled else { return false }
        return await UNUserNotificationCenter.current().notificationSettings().authorizationStatus != .denied
    }

    /// Returns false when notifications are blocked in Settings.
    static func enable() async -> Bool {
        let center = UNUserNotificationCenter.current()
        guard (try? await center.requestAuthorization(options: [.alert, .sound, .badge])) == true else { return false }
        UserDefaults.standard.set(true, forKey: enabledKey)
        // Only announce what happens from now on.
        if let newest = try? await Backend.shared.alerts(limit: 1).first { markSeen(newest.id) }
        schedule()
        return true
    }

    static func disable() {
        UserDefaults.standard.set(false, forKey: enabledKey)
        BGTaskScheduler.shared.cancel(taskRequestWithIdentifier: Config.rankTask)
    }

    static func markSeen(_ id: Int) {
        UserDefaults.standard.set(max(id, UserDefaults.standard.integer(forKey: seenKey)), forKey: seenKey)
    }

    static func schedule() {
        guard isEnabled else { return }
        let request = BGAppRefreshTaskRequest(identifier: Config.rankTask)
        request.earliestBeginDate = Date().addingTimeInterval(60 * 60)
        try? BGTaskScheduler.shared.submit(request)
    }

    static func refresh() async {
        schedule()
        guard isEnabled else { return }
        let seen = UserDefaults.standard.integer(forKey: seenKey)
        guard let new = try? await Backend.shared.alerts(after: seen), !new.isEmpty else { return }
        // Many at once, after checking everything, arrive as one.
        if new.count > 3 {
            let content = UNMutableNotificationContent()
            content.title = "\(new.count) ranking changes"
            content.body = RankAlert.summary(new)
            content.sound = .default
            try? await UNUserNotificationCenter.current().add(
                UNNotificationRequest(identifier: "rank-\(new[0].id)", content: content, trigger: nil))
            markSeen(new[0].id)
            return
        }
        for alert in new.reversed() {
            let content = UNMutableNotificationContent()
            content.title = "“\(alert.keyword.keyword)”"
            content.subtitle = alert.keyword.domain
            content.body = alert.message
            content.sound = .default
            try? await UNUserNotificationCenter.current().add(
                UNNotificationRequest(identifier: "rank-\(alert.id)", content: content, trigger: nil))
            markSeen(alert.id)
        }
    }
}
