#if DEBUG
import Foundation

/// Made-up figures for looking at the screens in UI tests. Not in release builds.
enum Demo {
    static let on = ProcessInfo.processInfo.arguments.contains("-demo")
    static let site = Site(id: UUID(), name: "xtube.fit", domain: "xtube.fit", currency: "USD", allowedHosts: ["xtube.fit"],
                           lastEventAt: Date(), createdAt: Date(), keys: [TrackingKey(publicKey: "rv_demo", revokedAt: nil)])
    static let sites = ProcessInfo.processInfo.arguments.contains("-demo-sites") ? [site, other("xvideo.it.com"), other("a-much-longer-name.example.com")] : [site]
    private static func other(_ domain: String) -> Site {
        Site(id: UUID(), name: domain, domain: domain, currency: "USD", allowedHosts: [domain], lastEventAt: nil, createdAt: Date(), keys: [TrackingKey(publicKey: "rv_demo", revokedAt: nil)])
    }
    static let term = MentionTerm(id: UUID(), siteId: site.id, term: "xtube", lastError: nil, lastCheckedAt: Date())

    /// A site on its first day: five visits and one sale, nothing before.
    static let new = ProcessInfo.processInfo.arguments.contains("-demo-new")

    private static func points(_ period: Period, back: Int) -> [DailyPoint] {
        if period.isDay { return hours(period, back: back) }
        return (0..<period.days).map { i in
            let day = Period.calendar.date(byAdding: .day, value: i - back * period.days, to: period.start())!
            if new {
                var p = DailyPoint(day: Period.day(day))
                if back == 0, i == period.days - 1 { (p.visitors, p.pageviews, p.purchases, p.revenueMinor) = (5, 5, 1, 4900) }
                return p
            }
            let wave = 1 + sin(Double(i + back * 5) / 2.3) * 0.45 + Double(i) / Double(period.days) * (back == 0 ? 0.9 : 0.2)
            var p = DailyPoint(day: Period.day(day))
            p.visitors = Int(420 * wave)
            p.pageviews = Int(1100 * wave)
            p.purchases = (i * 7 + back) % 5 + (i % 6 == 0 ? 4 : 0)
            p.revenueMinor = p.purchases * 4900
            return p
        }
    }

    /// Quiet at night, busiest in the evening. A new site's five visits come in the last hour.
    private static func hours(_ period: Period, back: Int) -> [DailyPoint] {
        let count = period == .today ? Period.calendar.component(.hour, from: Date()) + 1 : 24
        let day = Period.day(back == 0 ? period.start() : period.previousStart())
        return (0..<count).map { i in
            var p = DailyPoint(day: day + String(format: "T%02d", i))
            if new {
                if back == 0, period == .today, i == count - 1 { (p.visitors, p.pageviews, p.purchases, p.revenueMinor) = (5, 5, 1, 4900) }
                return p
            }
            p.visitors = Int(30 - 22 * cos(Double(i - 4) / 24 * 2 * .pi)) - back * 4
            p.pageviews = p.visitors * 3
            p.purchases = i % 7 == 3 ? 1 : 0
            p.revenueMinor = p.purchases * 4900
            return p
        }
    }

    static func overview(_ period: Period, all: Bool) -> Overview {
        let now = points(period, back: 0), before = points(period, back: 1)
        return Overview(points: now, current: Summary(points: now, visitors: now.reduce(0) { $0 + $1.visitors }),
                        previous: Summary(points: before, visitors: before.reduce(0) { $0 + $1.visitors }),
                        totals: Totals(visitors: 9000, sessions: 11000, bouncedSessions: 5300, avgDurationSeconds: 117, pagesPerVisit: 2.4, goalCompletions: 212),
                        breakdowns: ["utm_source": [.init(key: "google", visitors: 4210), .init(key: "x.com", visitors: 2380), .init(key: "direct", visitors: 1904), .init(key: "newsletter", visitors: 506)]],
                        currency: "USD", mixedCurrency: false, loadedAt: Date(), before: before,
                        sites: all ? SiteFigures.split(sites.enumerated().map { i, s in
                            SiteSeries(siteId: s.id, series: (before + now).map { p in
                                DailyPoint(day: p.day, visitors: p.visitors / (i * 3 + 1), revenueMinor: i == 2 ? 0 : p.revenueMinor / (i + 1), purchases: p.purchases)
                            })
                        }, from: now[0].day, visitors: Dictionary(uniqueKeysWithValues: sites.enumerated().map { ($1.id, 9000 / ($0 * 3 + 1)) }),
                                                       before: Dictionary(uniqueKeysWithValues: sites.enumerated().map { ($1.id, 7000 + $0 * 100) })) : nil)
    }

    /// Forty ordinary days with a spike, a quiet day and a big sale among them.
    static func insightDays(_ sites: [Site]) -> [SiteInsightDays] {
        let today = Period.calendar.startOfDay(for: Date())
        return sites.prefix(1).map { site in
            SiteInsightDays(siteId: site.id, days: (0..<40).map { i in
                let visitors = i == 38 ? 1180 : i == 24 ? 90 : 420 + i * 6 + i * 37 % 60
                return InsightDay(day: Period.day(Period.calendar.date(byAdding: .day, value: i - 39, to: today)!), visitors: visitors,
                                  week: 2100 + i * 30, revenueMinor: i == 31 ? 412_000 : 49_000 + i * 53 % 9 * 4900)
            })
        }
    }
    static let segments = [InsightSegment(dimension: "utm_source", key: "google", value: 742, usual: 214), InsightSegment(dimension: "country", key: "US", value: 610, usual: 180)]

    static func days(_ period: Period) -> [MentionDay] {
        if period.isDay { return [MentionDay(day: Period.day(period.start()), count: 2, avatars: [])] }
        return points(period, back: 0).enumerated().filter { $0.offset % 4 == 2 || $0.offset == period.days - 1 }
            .map { MentionDay(day: $0.element.day, count: $0.offset % 7 + 1, avatars: []) }
    }

    static let posts: [Mention] = [
        ("Ada Park", "adapark", "Been trying xtube for a week and the search is so much faster than what I used before.", 48200, 912),
        ("Leo Marsh", "leomarsh", "Is xtube down for anyone else or is it just me?", 6120, 34),
        ("Studio Nine", "studionine", "We moved our whole library to xtube. Thread on what broke, what didn't, and what we'd do differently next time.", 2204, 51),
        ("Kim", "kim_builds", "xtube shipped dark mode 🎉", 310, 8),
    ].enumerated().map { i, p in
        Mention(id: "\(1_000_000 + i)", postedAt: Date().addingTimeInterval(Double(-i) * 4000), name: p.0, handle: p.1, avatar: nil, body: p.2,
                likes: p.4, replies: 3, reposts: 5, views: p.3)
    }

    static let keywords = [
        keyword("xtube.fit", "xtube", 8, 14, boost: true), keyword("xtube.fit", "free workout videos", 23, 21), keyword("xtube.fit", "xtube fit", nil, nil),
        keyword("xtube.fit", "home workout app", 64, nil), keyword("xtube.fit", "stretching for beginners", nil, 97), keyword("xtube.fit", "yoga at home", 31, 31),
        keyword("flipagram.org", "flipagram", 4, nil, compared: false), keyword("weheartit.net", "we heart it", 28, 31),
    ]
    private static func keyword(_ domain: String, _ text: String, _ now: Int?, _ before: Int?, boost: Bool = false, compared: Bool = true) -> Keyword {
        Keyword(id: UUID(), siteId: site.id, keyword: text, domain: domain, country: "us", language: "en", alertThreshold: 3, lastPosition: now,
                previousPosition: before, bestPosition: now, lastUrl: nil, lastError: nil, lastCheckedAt: Date().addingTimeInterval(-3600),
                boostUntil: boost ? Date().addingTimeInterval(200_000) : nil, compared: compared, rankedPosition: now ?? before, rankedAt: Date().addingTimeInterval(now == nil ? -10_800 : 0))
    }

    static let alerts = [alert(9, "up", 14, 8, "xtube", hours: 0.4), alert(8, "dropped", 97, nil, "stretching for beginners", hours: 1), alert(7, "entered", nil, 64, "home workout app", hours: 27)]
    private static func alert(_ id: Int, _ kind: String, _ from: Int?, _ to: Int?, _ keyword: String, hours: Double) -> RankAlert {
        RankAlert(id: id, kind: kind, fromPosition: from, toPosition: to, createdAt: Date().addingTimeInterval(-hours * 3600), keyword: .init(keyword: keyword, domain: "xtube.fit"))
    }

    /// A position that comes and goes, checked every 3 hours.
    static let checks: [RankCheck] = [34, nil, nil, 31, 30, nil, 27, 29, nil, nil, 24, nil].enumerated().map { i, p in
        RankCheck(id: i, position: p, depth: 80, checkedAt: Date().addingTimeInterval(Double(i - 11) * 10_800), seenIn: p == nil ? 0 : nil, searches: p == nil ? 6 : nil)
    }
}
#endif
