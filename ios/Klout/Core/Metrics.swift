import Foundation

enum Metric: String, CaseIterable, Identifiable, Codable {
    case revenue, visitors, conversion, rpv, aov, pageviews
    var id: String { rawValue }

    var label: String {
        switch self {
        case .revenue: "Revenue"
        case .visitors: "Visitors"
        case .conversion: "Conversion"
        case .rpv: "Revenue / visitor"
        case .aov: "Order value"
        case .pageviews: "Page views"
        }
    }

    func format(_ value: Double, currency: String, compact: Bool = false) -> String {
        switch self {
        case .revenue, .rpv, .aov: Format.money(minor: value, currency: currency, compact: compact)
        case .conversion: Format.percent(value)
        case .visitors, .pageviews: Format.count(Int(value.rounded()))
        }
    }
}

/// A period's figures. `visitors` is counted distinctly by the database;
/// adding up daily visitors would count a returning person every day.
struct Summary: Codable, Equatable {
    var revenueMinor = 0
    var visitors = 0
    var purchases = 0
    var pageviews = 0

    init(points: [DailyPoint], visitors: Int) {
        revenueMinor = points.reduce(0) { $0 + $1.revenueMinor }
        purchases = points.reduce(0) { $0 + $1.purchases }
        pageviews = points.reduce(0) { $0 + $1.pageviews }
        self.visitors = visitors
    }

    init(point: DailyPoint) { self.init(points: [point], visitors: point.visitors) }

    func value(_ metric: Metric) -> Double {
        func ratio(_ a: Int, _ b: Int) -> Double { b > 0 ? Double(a) / Double(b) : 0 }
        switch metric {
        case .revenue: return Double(revenueMinor)
        case .visitors: return Double(visitors)
        case .conversion: return ratio(purchases, visitors)
        case .rpv: return ratio(revenueMinor, visitors)
        case .aov: return ratio(revenueMinor, purchases)
        case .pageviews: return Double(pageviews)
        }
    }

    /// Relative change, or nil when there is nothing to compare against.
    func change(_ metric: Metric, from previous: Summary) -> Double? {
        let before = previous.value(metric)
        guard before > 0 else { return nil }
        return (value(metric) - before) / before
    }
}

enum Series {
    /// Adds several sites together day by day. Money in another currency can't
    /// be added, so revenue counts only sites that use `currency`.
    static func combine(_ sites: [SiteSeries], currencies: [UUID: String], currency: String) -> [DailyPoint] {
        var days: [String: DailyPoint] = [:]
        for site in sites {
            let sameMoney = currencies[site.siteId, default: currency] == currency
            for p in site.series {
                var d = days[p.day] ?? DailyPoint(day: p.day)
                d.visitors += p.visitors
                d.sessions += p.sessions
                d.pageviews += p.pageviews
                d.bounced += p.bounced
                d.durationSeconds += p.durationSeconds
                d.goals += p.goals
                if sameMoney {
                    d.revenueMinor += p.revenueMinor
                    d.purchases += p.purchases
                }
                days[p.day] = d
            }
        }
        return days.values.sorted { $0.day < $1.day }
    }
}

extension SiteSeries {
    /// Two stretches of time, one after the other, for each site.
    static func join(_ first: [SiteSeries], _ then: [SiteSeries]) -> [SiteSeries] {
        then.map { t in SiteSeries(siteId: t.siteId, series: (first.first { $0.siteId == t.siteId }?.series ?? []) + t.series) }
    }
}

struct SiteFigures: Codable, Identifiable {
    let siteId: UUID
    let points: [DailyPoint]
    let current: Summary
    let previous: Summary
    var id: UUID { siteId }

    /// Splits each site's days into this period and the one before. Busiest first.
    static func split(_ series: [SiteSeries], from first: String, visitors: [UUID: Int], before: [UUID: Int]) -> [SiteFigures] {
        series.map { s in
            let now = s.series.filter { $0.day >= first }
            return SiteFigures(siteId: s.siteId, points: now, current: Summary(points: now, visitors: visitors[s.siteId] ?? 0),
                               previous: Summary(points: s.series.filter { $0.day < first }, visitors: before[s.siteId] ?? 0))
        }
        .sorted { ($0.current.visitors, $1.siteId.uuidString) > ($1.current.visitors, $0.siteId.uuidString) }
    }
}

struct Overview: Codable {
    var points: [DailyPoint]
    var current: Summary
    var previous: Summary
    var totals: Totals
    var breakdowns: [String: [BreakdownRow]]
    var currency: String
    /// True when some sites use another currency and are left out of revenue.
    var mixedCurrency: Bool
    var loadedAt: Date
    /// The equally long window before, day by day.
    var before: [DailyPoint]? = nil
    /// Each site by itself, when several are shown together.
    var sites: [SiteFigures]? = nil
}
