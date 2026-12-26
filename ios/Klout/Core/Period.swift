import Foundation

/// The reporting window. Days are the phone's own, from midnight to midnight where it is.
enum Period: Int, CaseIterable, Identifiable, Codable {
    case today = 1, yesterday = -1, week = 7, month = 30, quarter = 90
    var id: Int { rawValue }
    var days: Int { isDay ? 1 : rawValue }
    /// One day, shown hour by hour.
    var isDay: Bool { self == .today || self == .yesterday }

    static var calendar: Calendar {
        var c = Calendar(identifier: .gregorian)
        c.timeZone = .autoupdatingCurrent
        return c
    }

    static func day(_ date: Date) -> String {
        let p = calendar.dateComponents([.year, .month, .day], from: date)
        return String(format: "%04d-%02d-%02d", p.year!, p.month!, p.day!)
    }

    /// Like 2026-12-26T14.
    static func hour(_ date: Date) -> String { day(date) + String(format: "T%02d", calendar.component(.hour, from: date)) }
    static func isHour(_ day: String) -> Bool { day.contains("T") }

    /// The start of a day, or of an hour.
    static func date(_ day: String) -> Date? {
        let parts = day.split(separator: "T", omittingEmptySubsequences: false)
        let n = parts[0].split(separator: "-").compactMap { Int($0) }
        guard n.count == 3, parts.count <= 2 else { return nil }
        var hour = 0
        if parts.count == 2 {
            guard let h = Int(parts[1]), (0..<24).contains(h) else { return nil }
            hour = h
        }
        return calendar.date(from: DateComponents(year: n[0], month: n[1], day: n[2], hour: hour))
    }

    private static func add(_ days: Int, to date: Date) -> Date { calendar.date(byAdding: .day, value: days, to: date)! }

    /// First day of the window.
    func start(now: Date = Date()) -> Date {
        Self.add(self == .yesterday ? -1 : -(days - 1), to: Self.calendar.startOfDay(for: now))
    }

    /// Where the window stops: the end of its last day, not this moment.
    /// The phone's clock can be behind the server's, and then the newest visits
    /// would count as the future and go missing.
    func end(now: Date = Date()) -> Date {
        let today = Self.calendar.startOfDay(for: now)
        return self == .yesterday ? today.addingTimeInterval(-1) : Self.add(1, to: today)
    }

    /// First day of the equally long window before it.
    func previousStart(now: Date = Date()) -> Date { Self.add(-days, to: start(now: now)) }

    /// Today is compared with yesterday up to the same time, not with all of it.
    func previousEnd(now: Date = Date()) -> Date {
        let last = start(now: now).addingTimeInterval(-1)
        return self == .today ? min(Self.add(-1, to: now), last) : last
    }
}
