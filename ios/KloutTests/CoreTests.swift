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

    func testPeriodsAreWholeUTCDaysAndAdjacent() throws {
        let now = try XCTUnwrap(PostgresDate.parse("2026-03-02T23:30:00+00:00"))
        XCTAssertEqual(Period.day(Period.week.start(now: now)), "2026-02-24")
        XCTAssertEqual(Period.day(Period.week.previousStart(now: now)), "2026-02-17")
        XCTAssertEqual(Period.date("2026-02-24"), Period.week.start(now: now))
        XCTAssertNil(Period.date("nope"))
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

    func testAccessRules() {
        XCTAssertEqual(Access.normalizeHandle(" My Shop! "), "myshop")
        XCTAssertFalse(Access.isValidHandle("a!"))
        XCTAssertTrue(Access.isValidPin("012345"))
        XCTAssertFalse(Access.isValidPin("12345"))
        XCTAssertFalse(Access.isValidPin("12345a"))
        let h = Access.randomHandle()
        XCTAssertTrue(Access.isValidHandle(h))
        XCTAssertEqual(Access.normalizeHandle(h), h)
        XCTAssertTrue(Access.isDeviceHandle(h))
        XCTAssertFalse(Access.isDeviceHandle("d-shop"))
        XCTAssertTrue(Access.isValidPin(Access.randomPin()))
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
         "last_error":null,"last_checked_at":null}
        """
        XCTAssertEqual(try JSONDecoder.klout.decode(Keyword.self, from: Data(keyword.utf8)).change, 5)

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
}
