import Foundation

/// The reporting window. Days are UTC, matching how the database groups them.
enum Period: Int, CaseIterable, Identifiable, Codable {
    case week = 7, month = 30, quarter = 90
    var id: Int { rawValue }
    var label: String { "\(rawValue)D" }
    var days: Int { rawValue }
    /// Ends the sentence on the overview.
    var phrase: String { "in the last \(rawValue) days" }

    static let utc: Calendar = {
        var c = Calendar(identifier: .gregorian)
        c.timeZone = TimeZone(identifier: "UTC")!
        return c
    }()

    static func day(_ date: Date) -> String {
        let p = utc.dateComponents([.year, .month, .day], from: date)
        return String(format: "%04d-%02d-%02d", p.year!, p.month!, p.day!)
    }

    static func date(_ day: String) -> Date? {
        let n = day.split(separator: "-").compactMap { Int($0) }
        guard n.count == 3 else { return nil }
        return utc.date(from: DateComponents(year: n[0], month: n[1], day: n[2]))
    }

    /// First day of the window that ends today.
    func start(now: Date = Date()) -> Date {
        Self.utc.date(byAdding: .day, value: -(days - 1), to: Self.utc.startOfDay(for: now))!
    }

    /// First day of the equally long window before it.
    func previousStart(now: Date = Date()) -> Date {
        Self.utc.date(byAdding: .day, value: -days, to: start(now: now))!
    }
}
