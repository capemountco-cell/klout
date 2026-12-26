import Foundation

struct InsightDay: Codable, Equatable {
    let day: String
    let visitors: Int
    /// Different people in the 7 days up to this one.
    let week: Int
    let revenueMinor: Int
}

struct SiteInsightDays: Codable {
    let siteId: UUID
    let days: [InsightDay]
}

/// A source, country, device or first page that moved with the number.
struct InsightSegment: Codable, Equatable, Identifiable {
    let dimension: String
    let key: String
    let value: Double
    let usual: Double
    var id: String { dimension }
}

struct Insight: Identifiable, Equatable {
    enum Measure: String, CaseIterable {
        case visitors, week, revenue

        var title: String {
            switch self {
            case .visitors: "Daily visitors"
            case .week: "7-day visitors"
            case .revenue: "Revenue"
            }
        }

        var span: Int { self == .week ? 7 : 1 }

        func value(_ d: InsightDay) -> Double {
            switch self {
            case .visitors: Double(d.visitors)
            case .week: Double(d.week)
            case .revenue: Double(d.revenueMinor)
            }
        }

        func text(_ value: Double, currency: String) -> String {
            self == .revenue ? Format.money(minor: value, currency: currency) : Format.count(Int(value.rounded()))
        }
    }

    struct Point: Equatable {
        let day: String
        let actual: Double
        /// Nil while there wasn't enough history to expect anything.
        let range: Forecast.Range?
    }

    let siteId: UUID
    let measure: Measure
    let day: String
    let up: Bool
    let actual: Double
    let range: Forecast.Range
    /// The days leading up to it, for the chart.
    let points: [Point]
    /// Today isn't over, so the number can still grow.
    let isToday: Bool

    var id: String { "\(siteId.uuidString)-\(measure.rawValue)-\(day)-\(up ? "up" : "down")" }
    var title: String { "\(measure.title) \(up ? "spiked" : "dropped")" }

    func explanation(currency: String) -> String {
        let noun = measure == .revenue ? "in revenue" : measure == .week ? "visitors over 7 days" : "visitors"
        func t(_ v: Double) -> String { measure.text(v, currency: currency) }
        return "Going by the days before, Klout expected between \(t(range.low)) and \(t(range.high)) \(noun). You got \(t(actual))\(isToday ? " so far" : ""), \(up ? "above" : "below") that range."
    }
}

/// Predicts each day from the days before it, and how far off a normal day can
/// be. Works on a log scale, because traffic grows and wobbles in proportion.
enum Forecast {
    struct Range: Equatable {
        let expected: Double
        let low: Double
        let high: Double
        func contains(_ v: Double) -> Bool { v >= low && v <= high }
    }

    /// Days needed before the first prediction.
    static let history = 7
    /// Wide enough that an ordinary site sees a false alarm about once in half a year.
    private static let width = 3.2

    /// One entry per value: the range expected that day, without knowing it.
    static func ranges(_ values: [Double], counts: Bool, rolling: Bool) -> [Range?] {
        guard values.count > history else { return values.map { _ in nil } }
        let logs: [Double] = values.map { log1p(max($0, 0)) }
        // A rolling total carries over from day to day, so follow it closely.
        let follow = rolling ? 0.6 : 0.3
        var sum = 0.0
        for x in logs.prefix(history) { sum += x }
        var level: Double = rolling ? logs[history - 1] : sum / Double(history)
        var variance = 0.0
        for i in 0..<history {
            let off: Double = rolling ? (i > 0 ? logs[i] - logs[i - 1] : 0) : logs[i] - level
            variance += off * off / Double(history - 1)
        }
        // Weekends differ from weekdays: used once there are three weeks to learn from.
        var weekday = Array(repeating: 0.0, count: 7)
        if !rolling { for i in 0..<history { weekday[i] = (logs[i] - level) * 0.3 } }

        var out: [Range?] = Array(repeating: nil, count: history)
        for i in history..<values.count {
            let season = !rolling && i >= 21 ? weekday[i % 7] : 0
            let guess = level + season
            // Small numbers are noisy by nature: 3 visitors one day and 7 the next is nothing.
            let chance: Double = counts ? exp(-max(guess, 0)) : 0.05
            let spread: Double = max(variance, chance, 0.01).squareRoot() * width
            out.append(Range(expected: max(expm1(guess), 0), low: max(expm1(guess - spread), 0), high: expm1(guess + spread)))
            // A freak day only nudges what is expected next.
            let miss = min(max(logs[i] - guess, -spread), spread)
            let drift: Double = logs[i] - level - weekday[i % 7]
            weekday[i % 7] += 0.3 * min(max(drift, -spread), spread)
            level += follow * miss
            variance += 0.15 * (miss * miss - variance)
        }
        return out
    }
}

enum Insights {
    /// How far back unusual days are listed.
    static let window = 28
    private static let chartDays = 14

    /// Every unusual day lately, newest first.
    static func find(_ sites: [SiteInsightDays], today: String) -> [Insight] {
        sites.flatMap { site in
            let daily = find(.visitors, site, today)
            // The 7-day number follows the daily one; say it once.
            let weekly = find(.week, site, today).filter { w in
                guard let i = site.days.firstIndex(where: { $0.day == w.day }) else { return false }
                let near = site.days[max(i - 1, 0)...i].map(\.day)
                return !daily.contains { $0.up == w.up && near.contains($0.day) }
            }
            return daily + weekly + find(.revenue, site, today)
        }
        .sorted { ($0.day, $1.id) > ($1.day, $0.id) }
    }

    /// Whole days of visits still needed before anything can be called unusual.
    static func daysToGo(_ sites: [SiteInsightDays]) -> Int {
        max(Forecast.history + 1 - (sites.map(\.days.count).max() ?? 0), 0)
    }

    private static func find(_ measure: Insight.Measure, _ site: SiteInsightDays, _ today: String) -> [Insight] {
        // The first six 7-day totals of a new site aren't full weeks yet.
        let days = measure == .week ? Array(site.days.dropFirst(6)) : site.days
        let values = days.map(measure.value)
        let ranges = Forecast.ranges(values, counts: measure != .revenue, rolling: measure == .week)
        var found: [Insight] = []
        var last: (index: Int, up: Bool)?
        for i in days.indices {
            guard let range = ranges[i], !range.contains(values[i]) else { continue }
            let up = values[i] > range.high, isToday = days[i].day == today
            // An unfinished day can only be called high.
            if isToday, !up { continue }
            if measure == .revenue {
                // Occasional sales have no normal day to compare with.
                guard values[max(i - 14, 0)..<i].filter({ $0 > 0 }).count >= 5 else { continue }
            } else if abs(values[i] - range.expected) < 5 { continue }
            // A run of unusual days is one event.
            let continues = last.map { $0.index == i - 1 && $0.up == up } ?? false
            last = (i, up)
            if continues || i < days.count - window { continue }
            let from = max(i - chartDays + 1, 0)
            found.append(Insight(siteId: site.siteId, measure: measure, day: days[i].day, up: up, actual: values[i], range: range,
                                 points: (from...i).map { .init(day: days[$0].day, actual: values[$0], range: ranges[$0]) }, isToday: isToday))
        }
        return found
    }

    /// Keeps what explains a fair share of the change.
    static func segments(_ all: [InsightSegment], of insight: Insight) -> [InsightSegment] {
        let change = abs(insight.actual - insight.range.expected)
        return all.filter { $0.key != "(unknown)" && abs($0.value - $0.usual) >= change * 0.25 }
    }
}
