import XCTest
@testable import Klout

final class CoreTests: XCTestCase {
    func testParsesPostgresDates() throws {
        let whole = try XCTUnwrap(PostgresDate.parse("2026-12-24T10:00:00+00:00"))
        for (text, extra) in [("2026-12-24T10:00:00.5+00:00", 0.5), ("2026-12-24T10:00:00.123456+00:00", 0.123456), ("2026-12-24T12:00:00.25+02:00", 0.25)] {
            XCTAssertEqual(try XCTUnwrap(PostgresDate.parse(text)).timeIntervalSince(whole), extra, accuracy: 0.0001, text)
        }
        XCTAssertNil(PostgresDate.parse("yesterday"))
    }

    func testPeriodsAreWholeLocalDaysAndAdjacent() throws {
        let now = try XCTUnwrap(Period.date("2026-03-02T23")).addingTimeInterval(1800)
        XCTAssertEqual(Period.day(Period.week.start(now: now)), "2026-02-24")
        XCTAssertEqual(Period.day(Period.week.previousStart(now: now)), "2026-02-17")
        XCTAssertEqual(Period.date("2026-02-24"), Period.week.start(now: now))
        XCTAssertNil(Period.date("nope"))
        // Visits from the last moments still count when the phone's clock is behind.
        XCTAssertEqual(Period.week.end(now: now).timeIntervalSince(Period.calendar.startOfDay(for: now)), 86400)
        XCTAssertGreaterThan(Period.week.end(now: now), now)
    }

    func testTodayAndYesterday() throws {
        let midnight = try XCTUnwrap(Period.date("2026-03-02")), now = midnight.addingTimeInterval(9.5 * 3600)
        XCTAssertEqual(Period.hour(now), "2026-03-02T09")
        XCTAssertEqual(Period.date("2026-03-02T09"), midnight.addingTimeInterval(9 * 3600))
        XCTAssertNil(Period.date("2026-03-02T24"))
        XCTAssertNil(Period.date("2026-03-02Tx"))

        XCTAssertEqual(Period.today.start(now: now), midnight)
        XCTAssertEqual(Period.today.end(now: now), Period.date("2026-03-03"))
        XCTAssertEqual(Period.today.previousStart(now: now), Period.date("2026-03-01"))
        XCTAssertEqual(Period.today.previousEnd(now: now), now.addingTimeInterval(-86400), "compared with yesterday up to the same time")

        XCTAssertEqual(Period.yesterday.start(now: now), Period.date("2026-03-01"))
        XCTAssertEqual(Period.yesterday.end(now: now), midnight.addingTimeInterval(-1))
        XCTAssertEqual(Period.yesterday.previousStart(now: now), Period.date("2026-02-28"))
        XCTAssertEqual(Period.yesterday.previousEnd(now: now), Period.date("2026-03-01")!.addingTimeInterval(-1))
        XCTAssertNil(Period(rawValue: 0), "nothing saved yet isn't a period")
        XCTAssertEqual(Period.allCases.map(\.days), [1, 1, 7, 30, 90])
    }

    func testMovementBetweenChecks() {
        XCTAssertEqual(Movement(from: 30, to: 27), .up(3))
        XCTAssertEqual(Movement(from: 14, to: 30), .down(16))
        XCTAssertEqual(Movement(from: 30, to: 30), .same)
        XCTAssertEqual(Movement(from: nil, to: 14), .entered)
        XCTAssertEqual(Movement(from: 21, to: nil), .left)
        XCTAssertEqual(Movement(from: nil, to: nil), .outside)
    }

    func testCheckAllSkipsRecentChecks() {
        func keyword(_ text: String, minutesAgo: Double?) -> Keyword {
            Keyword(id: UUID(), siteId: UUID(), keyword: text, domain: "xtube.fit", country: "us", language: "en", alertThreshold: 1, lastPosition: nil, previousPosition: nil,
                    bestPosition: nil, lastUrl: nil, lastError: nil, lastCheckedAt: minutesAgo.map { Date().addingTimeInterval(-$0 * 60) }, boostUntil: nil, compared: true,
                    rankedPosition: nil, rankedAt: nil)
        }
        let all = [keyword("a", minutesAgo: 5), keyword("b", minutesAgo: 20), keyword("c", minutesAgo: nil), keyword("d", minutesAgo: 90)]
        XCTAssertEqual(Keyword.checkable(all).map(\.keyword), ["c", "d", "b"])
    }

    func testAlertSummary() {
        func alert(_ kind: String, _ to: Int?, _ word: String) -> RankAlert {
            RankAlert(id: 1, kind: kind, fromPosition: 14, toPosition: to, createdAt: Date(), keyword: .init(keyword: word, domain: "xtube.fit"))
        }
        XCTAssertEqual(RankAlert.summary([alert("up", 8, "xtube"), alert("dropped", nil, "yoga"), alert("down", 20, "gym"), alert("top10_in", 9, "fit")]),
                       "2 up, 2 down. xtube to #8, yoga to 100+ and 2 more.")
        XCTAssertEqual(RankAlert.summary([alert("down", 20, "gym")]), "1 down. gym to #20.")
    }

    func testPresence() {
        let now = Date()
        XCTAssertEqual(SitePresence.text(online: 3, last: now), "3 users online")
        XCTAssertEqual(SitePresence.text(online: 1, last: now), "1 user online")
        XCTAssertEqual(SitePresence.text(online: 0, last: nil), "No visits yet")
        XCTAssertEqual(SitePresence.text(online: nil, last: nil), "No visits yet")
        XCTAssertEqual(SitePresence.text(online: nil, last: now.addingTimeInterval(-20), now: now), "Last visit just now")
        XCTAssertTrue(SitePresence.text(online: 0, last: now.addingTimeInterval(-7200), now: now).hasPrefix("Last visit "))
    }

    func testHoursSplitLikeDays() {
        let id = UUID()
        let joined = SiteSeries.join([SiteSeries(siteId: id, series: [DailyPoint(day: "2026-03-01T23", visitors: 2)])],
                                     [SiteSeries(siteId: id, series: [DailyPoint(day: "2026-03-02T00", visitors: 3), DailyPoint(day: "2026-03-02T01", visitors: 1)])])
        let site = SiteFigures.split(joined, from: "2026-03-02", visitors: [id: 3], before: [id: 2])[0]
        XCTAssertEqual(site.points.map(\.day), ["2026-03-02T00", "2026-03-02T01"])
        XCTAssertEqual(site.current.visitors, 3)
        XCTAssertEqual(site.previous.visitors, 2)
        XCTAssertEqual(SiteSeries.join([], joined).first?.series.count, 3)
    }

    func testSummaryUsesDistinctVisitorsAndHandlesZero() {
        let points = [
            DailyPoint(day: "2026-01-01", visitors: 10, pageviews: 30, revenueMinor: 5000, purchases: 2),
            DailyPoint(day: "2026-01-02", visitors: 10, pageviews: 10, revenueMinor: 1000, purchases: 1),
        ]
        let s = Summary(points: points, visitors: 15)
        XCTAssertEqual(s.value(.revenue), 6000)
        XCTAssertEqual(s.value(.visitors), 15)
        XCTAssertEqual(s.value(.conversion), 0.2, accuracy: 0.0001)
        XCTAssertEqual(s.value(.rpv), 400)
        XCTAssertEqual(s.value(.aov), 2000)
        let empty = Summary(points: [], visitors: 0)
        for m in Metric.allCases { XCTAssertEqual(empty.value(m), 0) }
        XCTAssertNil(s.change(.revenue, from: empty))
        XCTAssertEqual(try XCTUnwrap(s.change(.visitors, from: Summary(points: [], visitors: 10))), 0.5, accuracy: 0.0001)
    }

    func testCombineNeverAddsDifferentCurrencies() {
        let a = UUID(), b = UUID()
        let day = DailyPoint(day: "2026-01-01", visitors: 5, revenueMinor: 100, purchases: 1)
        let out = Series.combine(
            [SiteSeries(siteId: a, series: [day]), SiteSeries(siteId: b, series: [day])],
            currencies: [a: "USD", b: "EUR"], currency: "USD")
        XCTAssertEqual(out.count, 1)
        XCTAssertEqual(out[0].visitors, 10)
        XCTAssertEqual(out[0].revenueMinor, 100)
        XCTAssertEqual(out[0].purchases, 1)
    }

    func testMoneyRespectsMinorUnits() {
        XCTAssertTrue(Format.money(minor: 4900, currency: "USD").contains("49.00"))
        XCTAssertTrue(Format.money(minor: 4900, currency: "JPY").contains("4,900"))
        XCTAssertEqual(Format.change(0.123), "+12%")
        XCTAssertEqual(Format.change(-0.5), "−50%")
        XCTAssertEqual(Format.duration(75), "1m 15s")
    }

    func testHosts() {
        XCTAssertEqual(Host.normalize(" https://www.Example.com/shop?x=1 "), "example.com")
        XCTAssertEqual(Host.normalize("blog.example.co.uk"), "blog.example.co.uk")
        for bad in ["", "example", "exa mple.com", ".com", "a..b"] { XCTAssertNil(Host.normalize(bad), bad) }
    }

    func testPrivateAccounts() {
        let h = Access.randomHandle()
        XCTAssertEqual(h.count, 28)
        XCTAssertTrue(h.hasPrefix("d-") && h.dropFirst(2).allSatisfy(\.isHexDigit))
        XCTAssertNotEqual(h, Access.randomHandle())
        let pin = Access.randomPin()
        XCTAssertTrue(pin.count == 6 && pin.allSatisfy(\.isNumber))
    }

    func testThreeHourChecksEnd() throws {
        let json = #"{"id":"7B1C1B0E-3B7B-4C7B-9B5E-2B7B3B7B3B7B","site_id":"7B1C1B0E-3B7B-4C7B-9B5E-2B7B3B7B3B7B","keyword":"xtube","domain":"xtube.fit","country":"us","language":"en","alert_threshold":3,"boost_until":"2026-12-27T16:00:00.123456+00:00"}"#
        var k = try JSONDecoder.klout.decode(Keyword.self, from: Data(json.utf8))
        let end = try XCTUnwrap(k.boostUntil)
        XCTAssertTrue(k.isBoosted(now: end.addingTimeInterval(-1)))
        XCTAssertFalse(k.isBoosted(now: end.addingTimeInterval(1)))
        k.boostUntil = nil
        XCTAssertFalse(k.isBoosted(now: end))
    }

    func testDecodesServerPayloads() throws {
        let site = """
        [{"id":"af7525fe-a726-41bb-a95b-8b857a18f92f","name":"Shop","domain":null,"currency":"USD","allowed_hosts":["a.com"],
          "last_event_at":null,"created_at":"2026-12-24T01:02:03.123456+00:00",
          "klout_tracking_keys":[{"public_key":"rv_old","revoked_at":"2026-12-24T01:02:03+00:00"},{"public_key":"rv_new","revoked_at":null}]}]
        """
        XCTAssertEqual(try JSONDecoder.klout.decode([Site].self, from: Data(site.utf8))[0].trackingKey, "rv_new")

        let keyword = """
        {"id":"af7525fe-a726-41bb-a95b-8b857a18f92f","site_id":"af7525fe-a726-41bb-a95b-8b857a18f92f","keyword":"k","domain":"a.com",
         "country":"us","language":"en","alert_threshold":3,"last_position":4,"previous_position":9,"best_position":4,"last_url":null,
         "last_error":null,"last_checked_at":"2026-01-01T00:00:00Z"}
        """
        XCTAssertEqual(try JSONDecoder.klout.decode(Keyword.self, from: Data(keyword.utf8)).movement, .up(5))

        let alert = """
        {"id":1,"kind":"top10_in","from_position":14,"to_position":8,"created_at":"2026-12-24T01:02:03+00:00","klout_keywords":{"keyword":"k","domain":"a.com"}}
        """
        let decoded = try JSONDecoder.klout.decode(RankAlert.self, from: Data(alert.utf8))
        XCTAssertEqual(decoded.message, "Reached the top 10: #14 to #8")
        XCTAssertTrue(decoded.isGood)
    }

    func testCachedDataSurvivesARoundTrip() throws {
        let o = Overview(points: [DailyPoint(day: "2026-01-01")], current: Summary(points: [], visitors: 1), previous: Summary(points: [], visitors: 0),
                         totals: Totals(), breakdowns: ["page": [BreakdownRow(key: "/", visitors: 2)]], currency: "USD", mixedCurrency: false, loadedAt: Date())
        let back = try JSONDecoder.klout.decode(Overview.self, from: JSONEncoder.klout.encode(o))
        XCTAssertEqual(back.current, o.current)
        XCTAssertEqual(back.breakdowns["page"]?.first?.visitors, 2)
    }

    func testSnippetPointsAtTheCollector() {
        XCTAssertEqual(Snippet.html(key: "rv_1"), "<script defer src=\"\(Config.supabaseURL)/functions/v1/klout-collect/rv.js\" data-key=\"rv_1\"></script>")
    }

    func testChartMarkersDontOverlapAndCatchNearbyTaps() {
        let days = (1...30).map { String(format: "2026-01-%02d", $0) }
        func day(_ n: Int, _ count: Int) -> MentionDay { MentionDay(day: days[n], count: count, avatars: []) }
        // 30 days: a marker covers 4 days, and the busier of two neighbours stays.
        let marks = ChartDays.markers([day(3, 1), day(5, 9), day(20, 2), day(24, 2), MentionDay(day: "2025-12-01", count: 50, avatars: [])], in: days)
        XCTAssertEqual(marks.map(\.day), [days[5], days[20], days[24]])
        XCTAssertEqual(ChartDays.snap(6, to: marks, in: days), 5)
        XCTAssertEqual(ChartDays.snap(12, to: marks, in: days), 12)
        // A week has room for every day, so taps are exact.
        let week = Array(days.prefix(7))
        XCTAssertEqual(ChartDays.markers((0..<7).map { day($0, 1) }, in: week).count, 7)
        XCTAssertEqual(ChartDays.snap(3, to: [day(4, 1)], in: week), 3)
        XCTAssertTrue(ChartDays.markers([], in: []).isEmpty)
    }

    func testDecodesPostsFromX() throws {
        let json = """
        [{"id":"2015410770834591992","posted_at":"2026-01-25T13:05:46+00:00","name":"Sweep","handle":"0xsweep","avatar":null,"body":"hi",
          "likes":89,"replies":5,"reposts":12,"views":4500}]
        """
        let post = try JSONDecoder.klout.decode([Mention].self, from: Data(json.utf8))[0]
        XCTAssertEqual(post.link.absoluteString, "https://x.com/0xsweep/status/2015410770834591992")
    }

    /// Saved by a version that didn't have the previous period's days yet.
    func testOlderCachedFiguresStillOpen() throws {
        let o = Overview(points: [], current: Summary(points: [], visitors: 1), previous: Summary(points: [], visitors: 0), totals: Totals(),
                         breakdowns: [:], currency: "USD", mixedCurrency: false, loadedAt: Date())
        let data = try JSONEncoder.klout.encode(o)
        XCTAssertFalse(String(decoding: data, as: UTF8.self).contains("before"))
        XCTAssertNil(try JSONDecoder.klout.decode(Overview.self, from: data).before)
    }

    func testLiveFeedShowsOnlyWhatPeopleDo() {
        func item(_ type: String, _ label: String) -> FeedItem { FeedItem(type: type, label: label, at: Date()) }
        XCTAssertFalse(item("vital", "LCP").isActivity)
        XCTAssertFalse(item("engagement", "/").isActivity)
        XCTAssertEqual(item("pageview", "/").text, "Viewed the home page")
        XCTAssertEqual(item("pageview", "/pricing").text, "Viewed /pricing")
        XCTAssertEqual(item("custom", "signup").text, "signup")
    }

    func testPagesOpenOnlyOnTheirOwnSite() {
        XCTAssertEqual(PageLink.url(domain: "xtube.fit", path: "/v/2130462691529502802")?.absoluteString, "https://xtube.fit/v/2130462691529502802")
        XCTAssertEqual(PageLink.url(domain: "xtube.fit", path: "/")?.absoluteString, "https://xtube.fit/")
        XCTAssertNil(PageLink.url(domain: nil, path: "/"))
        for bad in [".evil.com/", "@evil.com/", ":81/", "evil", ""] { XCTAssertNil(PageLink.url(domain: "xtube.fit", path: bad), bad) }
    }

    func testSiteCardsSplitPeriodsAndPutTheBusiestFirst() {
        let a = UUID(), b = UUID()
        let series = [a, b].map { SiteSeries(siteId: $0, series: [DailyPoint(day: "2026-01-01", revenueMinor: 100), DailyPoint(day: "2026-01-02", revenueMinor: 300)]) }
        let cards = SiteFigures.split(series, from: "2026-01-02", visitors: [b: 7], before: [b: 5, a: 2])
        XCTAssertEqual(cards.map(\.siteId), [b, a])
        XCTAssertEqual(cards[0].points.map(\.day), ["2026-01-02"])
        XCTAssertEqual(cards[0].current.revenueMinor, 300)
        XCTAssertEqual(cards[0].previous.revenueMinor, 100)
        XCTAssertEqual(cards[1].current.visitors, 0)
    }

    func testPlotTouch() {
        // Every point can be hit, and a finger past the edge gets the last one.
        XCTAssertEqual((0..<30).map { Plot.index(at: (Double($0) + 0.5) / 30, count: 30) }, Array(0..<30))
        XCTAssertEqual(Plot.index(at: 1.2, count: 30), 29)
        XCTAssertEqual(Plot.index(at: -0.1, count: 30), 0)
    }

    func testCurveStaysBetweenItsPoints() {
        let y: [CGFloat] = [0, 0, 74, 198, 31, 31, 400, 0]
        let p = y.enumerated().map { CGPoint(x: CGFloat($0) * 10, y: $1) }, m = Plot.slopes(p)
        XCTAssertEqual(m.count, p.count)
        for i in 1..<p.count {
            let low = min(y[i - 1], y[i]) - 0.001, high = max(y[i - 1], y[i]) + 0.001
            for t in stride(from: CGFloat(0), through: 1, by: 0.05) {
                let a = y[i - 1], b = y[i - 1] + m[i - 1] * 10 / 3, c = y[i] - m[i] * 10 / 3, d = y[i], u = 1 - t
                let at = u * u * u * a + 3 * u * u * t * b + 3 * u * t * t * c + t * t * t * d
                XCTAssertTrue(at >= low && at <= high, "\(at) between points \(i - 1) and \(i)")
            }
        }
        XCTAssertEqual(Plot.slopes([]), [])
        XCTAssertEqual(Plot.slopes([.zero]), [0])
        XCTAssertEqual(Plot.slopes([.zero, CGPoint(x: 2, y: 4)]), [2, 2])
    }

    func testAxis() {
        XCTAssertEqual(Plot.half(of: 198, whole: true), 100)
        XCTAssertEqual(Plot.half(of: 804, whole: true), 500)
        XCTAssertEqual(Plot.half(of: 1, whole: true), 1)
        XCTAssertEqual(Plot.half(of: 3, whole: true), 2, "nobody is half a visitor")
        XCTAssertEqual(Plot.half(of: 0, whole: true), 1)
        XCTAssertEqual(Plot.half(of: 0.031, whole: false), 0.02, accuracy: 0.0001)
        for most in [1.0, 7, 19, 21, 99, 101, 4_999, 123_456] {
            let half = Plot.half(of: most, whole: true)
            XCTAssertGreaterThanOrEqual(half * 2, most)
            XCTAssertLessThanOrEqual(half * 2, max(most * 2, 2), "the line uses at least half the room")
        }
    }

    func testLineStartsBesideTheFirstVisit() {
        XCTAssertEqual(Plot.start([0, 0, 0, 5, 0]), 2)
        XCTAssertEqual(Plot.start([5, 0]), 0)
        XCTAssertNil(Plot.start([0, 0]))
    }

    func testRankAxis() {
        XCTAssertEqual(Plot.ranks([8, 14, 34]).first, 5)
        XCTAssertEqual(Plot.ranks([8, 14, 34]).last, 50)
        XCTAssertEqual(Plot.ranks([30]), [20, 30, 50])
        XCTAssertEqual(Plot.ranks([1]), [1, 3])
        XCTAssertEqual(Plot.ranks([100]), [50, 100])
        XCTAssertEqual(Plot.ranks([]), [1, 10, 100])
        XCTAssertLessThanOrEqual(Plot.ranks([1, 100]).count, 5)
        let all = Plot.ranks([1, 100])
        XCTAssertEqual(Plot.depth(1, in: all), 0)
        XCTAssertEqual(Plot.depth(100, in: all), 1)
        XCTAssertGreaterThan(Plot.depth(10, in: all) - Plot.depth(5, in: all), Plot.depth(90, in: all) - Plot.depth(85, in: all))
    }

    func testAxisMoney() {
        // The currency sign depends on the phone's region.
        XCTAssertTrue(Format.axis(minor: 10_000, currency: "USD").hasSuffix("100"))
        XCTAssertTrue(Format.axis(minor: 150, currency: "USD").hasSuffix("1.50"))
        XCTAssertTrue(Format.axis(minor: 2_500_000, currency: "USD").hasSuffix("25K"))
        XCTAssertTrue(Format.axis(minor: 500, currency: "JPY").hasSuffix("500"))
    }

    func testMinutesEndWithTheCurrentOne() {
        let now = Date(timeIntervalSince1970: 1_800_000_030)
        let at = { (ago: Double, views: Int) in LivePoint(bucket: Date(timeIntervalSince1970: 1_800_000_000 - ago * 60), views: views) }
        let m = Plot.minutes([at(0, 3), at(29, 2), at(30, 9)], now: now)
        XCTAssertEqual(m.count, 30)
        XCTAssertEqual(m.last, 3)
        XCTAssertEqual(m.first, 2, "older minutes are left out")
        XCTAssertEqual(m.reduce(0, +), 5)
    }

    // MARK: Insights

    private func insightDays(_ visitors: [Int], week: [Int]? = nil, revenue: [Int]? = nil) -> SiteInsightDays {
        let start = Period.date("2026-01-01")!
        return SiteInsightDays(siteId: UUID(), days: visitors.indices.map { i in
            InsightDay(day: Period.day(start.addingTimeInterval(Double(i) * 86400)), visitors: visitors[i], week: week?[i] ?? 0, revenueMinor: revenue?[i] ?? 0)
        })
    }

    private let calm = [100, 108, 95, 103, 99, 92, 105, 98, 110, 101, 96, 104, 99, 107, 94, 102, 100, 97, 106, 103]

    func testASpikeIsFoundOnceAndExplained() {
        let site = insightDays(calm + [400, 410, 100])
        let found = Insights.find([site], today: "2026-02-28")
        XCTAssertEqual(found.map(\.title), ["Daily visitors spiked"])
        XCTAssertEqual(found.first?.day, "2026-01-21")
        XCTAssertEqual(found.first?.points.count, 14)
        XCTAssertEqual(found.first?.points.last?.actual, 400)
        XCTAssertTrue(found.first?.explanation(currency: "USD").hasSuffix("You got 400, above that range.") == true)
    }

    func testOrdinaryDaysStayQuiet() {
        XCTAssertTrue(Insights.find([insightDays(calm)], today: "2026-01-20").isEmpty)
        XCTAssertTrue(Insights.find([insightDays([3, 1, 4, 2, 5, 3, 2, 6, 1, 4, 7, 2])], today: "").isEmpty, "tiny numbers are noise")
        let weekends = (0..<56).map { $0 % 7 < 5 ? 200 + $0 % 3 * 9 : 90 + $0 % 2 * 6 }
        XCTAssertTrue(Insights.find([insightDays(weekends)], today: "").isEmpty, "quiet weekends are normal")
    }

    func testAnUnfinishedDayIsNeverADrop() {
        let site = insightDays(calm + [4])
        XCTAssertTrue(Insights.find([site], today: "2026-01-21").isEmpty)
        XCTAssertEqual(Insights.find([site], today: "2026-01-22").map(\.title), ["Daily visitors dropped"])
    }

    func testWeeklyVisitorsAndRevenue() {
        let week = (0..<20).map { 500 + $0 % 3 * 4 }
        let slow = insightDays(calm, week: week.dropLast() + [900])
        XCTAssertEqual(Insights.find([slow], today: "").map(\.measure), [.week])
        let both = insightDays(calm + [400], week: week + [900])
        XCTAssertEqual(Insights.find([both], today: "").map(\.measure), [.visitors], "one event, said once")
        let sales = insightDays(calm + [101], revenue: calm.map { $0 * 100 } + [90_000])
        XCTAssertEqual(Insights.find([sales], today: "").map(\.measure), [.revenue])
        let rare = insightDays(calm + [101], revenue: calm.map { _ in 0 } + [90_000])
        XCTAssertTrue(Insights.find([rare], today: "").isEmpty, "a first sale isn't a trend")
    }

    func testInsightsWaitForAWeekOfVisits() {
        XCTAssertEqual(Insights.daysToGo([]), 8)
        XCTAssertEqual(Insights.daysToGo([insightDays([1, 2, 3])]), 5)
        XCTAssertEqual(Insights.daysToGo([insightDays(calm)]), 0)
        XCTAssertTrue(Insights.find([insightDays([1, 2, 900])], today: "").isEmpty)
    }

    func testOnlySegmentsThatExplainTheChangeAreShown() {
        let insight = Insights.find([insightDays(calm + [400])], today: "")[0]
        let all = [InsightSegment(dimension: "utm_source", key: "google", value: 330, usual: 40), InsightSegment(dimension: "country", key: "US", value: 30, usual: 20),
                   InsightSegment(dimension: "device", key: "(unknown)", value: 300, usual: 0)]
        XCTAssertEqual(Insights.segments(all, of: insight).map(\.key), ["google"])
    }

    // MARK: Rankings

    private func keyword(_ text: String, _ domain: String = "xtube.fit", now: Int? = nil, before: Int? = nil, checked: Bool = true, compared: Bool? = true) -> Keyword {
        Keyword(id: UUID(), siteId: UUID(), keyword: text, domain: domain, country: "us", language: "en", alertThreshold: 3, lastPosition: now, previousPosition: before,
                bestPosition: nil, lastUrl: nil, lastError: nil, lastCheckedAt: checked ? Date() : nil, boostUntil: nil, compared: compared)
    }

    func testMovement() {
        XCTAssertEqual(keyword("a", checked: false).movement, .unchecked)
        XCTAssertEqual(keyword("a", now: 30, compared: false).movement, .first)
        XCTAssertEqual(keyword("a", now: 30, compared: nil).movement, .first, "an older cache")
        XCTAssertEqual(keyword("a", now: 30).movement, .entered)
        XCTAssertEqual(keyword("a", before: 30).movement, .left)
        XCTAssertEqual(keyword("a").movement, .outside)
        XCTAssertEqual(keyword("a", now: 8, before: 14).movement, .up(6))
        XCTAssertEqual(keyword("a", now: 14, before: 8).movement, .down(6))
        XCTAssertEqual(keyword("a", now: 8, before: 8).movement, .same)
    }

    func testSaysWhenGooglesAnswersDiffered() {
        var k = keyword("omegle", now: 3)
        XCTAssertNil(k.agreement)
        (k.lastSeenIn, k.lastSearches) = (6, 6)
        XCTAssertNil(k.agreement)
        k.lastSeenIn = 3
        XCTAssertTrue(k.agreement?.hasPrefix("Google showed this site in 3 of 6 searches.") == true)
    }

    func testChecksAreListedByDayAndHour() throws {
        var pacific = Calendar(identifier: .gregorian)
        pacific.timeZone = try XCTUnwrap(TimeZone(identifier: "America/Los_Angeles"))
        func at(_ s: String) throws -> Date { try XCTUnwrap(ISO8601DateFormatter().date(from: s)) }
        // 07:30 UTC is still the evening before in California.
        let checks = [
            RankCheck(id: 1, position: 30, depth: 30, checkedAt: try at("2026-12-24T07:30:00Z")),
            RankCheck(id: 2, position: nil, depth: 80, checkedAt: try at("2026-12-24T17:00:00Z")),
            RankCheck(id: 3, position: 28, depth: 30, checkedAt: try at("2026-12-24T20:00:00Z")),
        ]
        XCTAssertEqual(RankDay.make(checks, calendar: pacific).map { $0.checks.map(\.id) }, [[3, 2], [1]])
        XCTAssertEqual(RankDay.newest(2, of: checks, calendar: pacific).map { $0.checks.map(\.id) }, [[3, 2]])
    }

    func testKeywordsAreGroupedByWebsite() {
        let groups = KeywordGroup.make([keyword("zebra"), keyword("we heart it", "weheartit.net", now: 31, before: 28), keyword("apple", "www.Xtube.fit"),
                                        keyword("xtube", now: 30, before: 41), keyword("best", now: 4)])
        XCTAssertEqual(groups.map(\.domain), ["xtube.fit", "weheartit.net"], "the site with the best position first")
        XCTAssertEqual(groups[0].keywords.map(\.keyword), ["best", "xtube", "apple", "zebra"])
        XCTAssertEqual([groups[0].ranked, groups[0].rising, groups[0].falling], [2, 2, 0])
        XCTAssertEqual(groups[1].falling, 1)
    }

    func testRankingsOrder() {
        let all = [keyword("fell", "a.com", now: 5, before: 2), keyword("out", "a.com"), keyword("left", "a.com", before: 90), keyword("first", "b.com", now: 9, compared: false),
                   keyword("up", "c.com", now: 20, before: 60), keyword("entered", "c.com", now: 95), keyword("tie", "c.com", now: 20, before: 22)]
        XCTAssertEqual(RankOrder.rank.sorted(all).map(\.keyword), ["fell", "first", "up", "tie", "entered", "out", "left"])
        XCTAssertEqual(RankOrder.climb.sorted(all).map(\.keyword), ["up", "entered", "tie", "first", "out", "fell", "left"])
        XCTAssertEqual(KeywordGroup.make(all).map(\.domain), ["a.com", "b.com", "c.com"])
        XCTAssertEqual(KeywordGroup.make(all, by: .climb).map(\.domain), ["c.com", "b.com", "a.com"])
    }

    func testFoldedPoints() {
        XCTAssertEqual(Plot.fold([1, 2, 3], into: 14), [1, 2, 3])
        XCTAssertEqual(Plot.fold([1, 2, 3, 4, 5], into: 2), [3, 12], "the newest point is whole")
        let quarter = Plot.fold(Array(repeating: 1, count: 90), into: 14)
        XCTAssertLessThanOrEqual(quarter.count, 14)
        XCTAssertEqual(quarter.reduce(0, +), 90, "nothing is lost")
        XCTAssertEqual(Plot.fold([], into: 14), [])
    }

    func testVisitorCalendar() {
        // A Saturday.
        let today = Period.date("2026-12-26")!
        let c = VisitorCalendar(days: [("2026-12-26", 40), ("2026-12-25", 40), ("2026-12-24", 10), ("2026-10-31", 5), ("2026-09-29", 900)], today: today, firstWeekday: 1)
        XCTAssertEqual(c.months.map { Period.day($0.first) }, ["2026-10-01", "2026-11-01", "2026-12-01"], "September is only partly covered; a quiet November in between stays")
        let december = c.months[2]
        XCTAssertEqual(december.days.count, 31)
        XCTAssertEqual(december.lead, 2, "the 1st is a Tuesday")
        XCTAssertEqual(december.days[24].visitors, 40)
        XCTAssertEqual(december.days.filter(\.isToday).map(\.date), [today])
        XCTAssertEqual(december.days.filter(\.isAhead).count, 5)
        XCTAssertEqual(december.best?.date, today, "the later of two level days")
        XCTAssertNil(c.months[1].best)

        XCTAssertEqual(VisitorCalendar(days: [], today: today, firstWeekday: 2).months.map(\.lead), [1], "Monday first")
        XCTAssertEqual(VisitorCalendar(days: [("2026-12-24", 3)], today: today, firstWeekday: 7).months.map(\.lead), [3], "Saturday first, and nothing before the first visit")
        // February 2026 starts on a Sunday, and the window reaches back to January 1.
        let march = VisitorCalendar(days: [("2026-01-01", 1)], today: Period.date("2026-03-31")!, firstWeekday: 1)
        XCTAssertEqual(march.months.map(\.days.count), [31, 28, 31])
        XCTAssertEqual(march.months.map(\.lead), [4, 0, 0])
    }
}
