import XCTest

/// Walks through the screens with a month of made-up figures, no network, and
/// checks that everything tappable is big enough for a thumb.
final class DemoTests: XCTestCase {
    private var app: XCUIApplication!

    override func setUp() {
        continueAfterFailure = true
        app = XCUIApplication()
        app.launchArguments = ["-demo", "-tab", "overview", "-metric", "visitors", "-period", "30", "-closedDomains", ""]
    }

    private func shot(_ name: String) {
        let a = XCTAttachment(screenshot: app.screenshot())
        a.name = name
        a.lifetime = .keepAlways
        add(a)
    }

    private func checkTargets(_ screen: String) {
        let bars = app.navigationBars.buttons.allElementsBoundByIndex.map(\.frame)
        // Asking whether something off screen can be tapped is an error, not a no.
        let screenFrame = app.frame
        for b in app.buttons.allElementsBoundByIndex where b.exists && screenFrame.contains(CGPoint(x: b.frame.midX, y: b.frame.midY)) && b.isHittable && !bars.contains(b.frame) {
            XCTAssertGreaterThanOrEqual(min(b.frame.width, b.frame.height), 44, "\(screen): “\(b.label)” is too small to tap")
        }
    }

    func testScreens() {
        app.launch()
        let chart = app.descendants(matching: .any)["chart"].firstMatch
        XCTAssertTrue(chart.waitForExistence(timeout: 30))
        shot("demo-01-overview")
        checkTargets("Overview")

        let day = app.descendants(matching: .any)["pickedDay"].firstMatch
        for _ in 0..<4 where !(day.exists && day.isHittable) { app.swipeUp(velocity: .slow) }
        let today = day.label
        app.buttons["Previous day"].tap()
        XCTAssertNotEqual(day.label, today, "the arrows move a day")
        let yesterday = day.label
        chart.coordinate(withNormalizedOffset: CGVector(dx: 0.3, dy: 0.5)).tap()
        XCTAssertNotEqual(day.label, yesterday, "a tap on the chart picks a day")
        XCTAssertNotEqual(day.label, today)
        shot("demo-02-day")
        checkTargets("Day")

        // The chart mustn't hold on to a swipe: the page has to move with it.
        let before = chart.frame.minY
        chart.swipeUp(velocity: .slow)
        XCTAssertLessThan(chart.frame.minY, before - 40, "a swipe on the chart scrolls the page")
        app.swipeDown(velocity: .slow)

        // Back to today, which has posts.
        for _ in 0..<40 where app.buttons["Next day"].isEnabled { app.buttons["Next day"].tap() }
        XCTAssertEqual(day.label, today)
        let post = app.descendants(matching: .any)["post"].firstMatch
        XCTAssertTrue(post.waitForExistence(timeout: 10))
        app.swipeUp()
        shot("demo-03-posts")
        checkTargets("Posts")

        app.buttons["tab-rankings"].tap()
        XCTAssertTrue(app.buttons["keywordRow"].firstMatch.waitForExistence(timeout: 10))
        shot("demo-04-rankings")
        checkTargets("Rankings")
        app.buttons["tab-sites"].tap()
        XCTAssertTrue(app.buttons["siteRow"].firstMatch.waitForExistence(timeout: 10), "the tabs still work")
        shot("demo-05-sites")
        checkTargets("Sites")
        app.buttons["tab-settings"].tap()
        shot("demo-06-settings")
        checkTargets("Settings")
    }

    func testAllSites() {
        app.launchArguments.append("-demo-sites")
        app.launch()
        let card = app.buttons["siteCard"].firstMatch
        XCTAssertTrue(card.waitForExistence(timeout: 30))
        XCTAssertEqual(app.buttons.matching(identifier: "siteCard").count, 3)
        shot("demo-09-all-sites")
        checkTargets("All sites")
        card.tap()
        let back = app.buttons["allSites"]
        XCTAssertTrue(back.waitForExistence(timeout: 10), "a card opens its site")
        shot("demo-10-one-site")
        checkTargets("One site")
        back.tap()
        XCTAssertTrue(card.waitForExistence(timeout: 10))
    }

    func testInsights() {
        app.launch()
        let card = app.buttons["insight"].firstMatch
        XCTAssertTrue(app.descendants(matching: .any)["chart"].firstMatch.waitForExistence(timeout: 30))
        for _ in 0..<8 where !(card.exists && card.isHittable) { app.swipeUp(velocity: .slow) }
        app.swipeUp(velocity: .slow)
        shot("demo-11-insights")
        checkTargets("Insights")
        let all = app.buttons["allInsights"]
        for _ in 0..<4 where !all.isHittable { app.swipeUp(velocity: .slow) }
        XCTAssertTrue(all.isHittable, "the page scrolls down to the insights")
        all.tap()
        XCTAssertTrue(app.navigationBars["Insights"].waitForExistence(timeout: 10))
        XCTAssertEqual(app.buttons.matching(identifier: "insight").count, 3)
        shot("demo-12-all-insights")
        checkTargets("All insights")
        card.tap()
        XCTAssertTrue(app.navigationBars["Insight"].waitForExistence(timeout: 10))
        shot("demo-13-insight")
        let driver = app.descendants(matching: .any)["driver"].firstMatch
        XCTAssertTrue(driver.waitForExistence(timeout: 10))
        app.swipeUp()
        shot("demo-14-drivers")
        checkTargets("Insight")
    }

    func testRankingGroups() {
        // Without a fixed launch value, so that folding is really remembered.
        app.launchArguments = ["-demo", "-tab", "rankings"]
        app.launch()
        let domains = app.buttons.matching(identifier: "domain"), rows = app.buttons.matching(identifier: "keywordRow"), all = app.buttons["toggleAll"]
        XCTAssertTrue(domains.firstMatch.waitForExistence(timeout: 30))
        if rows.count == 0 { all.tap() }
        XCTAssertEqual(domains.count, 3)
        XCTAssertEqual(rows.count, 8)
        shot("demo-15-groups")
        all.tap()
        XCTAssertTrue(rows.firstMatch.waitForNonExistence(timeout: 5), "closing all hides the keywords")
        XCTAssertEqual(domains.count, 3)
        shot("demo-16-groups-closed")
        checkTargets("Closed groups")
        domains.element(boundBy: 2).tap()
        XCTAssertTrue(rows.firstMatch.waitForExistence(timeout: 5))
        XCTAssertEqual(rows.count, 6, "only that website's keywords")
        shot("demo-17-one-group")
        checkTargets("One group")
        app.terminate()
        app.launch()
        XCTAssertTrue(rows.firstMatch.waitForExistence(timeout: 30))
        XCTAssertEqual(rows.count, 6, "still folded after a restart")
    }

    func testRankTimeline() {
        app.launchArguments = ["-demo", "-tab", "rankings", "-closedDomains", "flipagram.org weheartit.net"]
        app.launch()
        let row = app.buttons.matching(NSPredicate(format: "identifier == 'keywordRow' AND label CONTAINS 'Last #97'")).firstMatch
        XCTAssertTrue(row.waitForExistence(timeout: 30), "a dropped keyword still says when it ranked")
        for _ in 0..<6 where !row.isHittable { app.swipeUp(velocity: .slow) }
        shot("demo-18-last-ranked")
        row.tap()
        XCTAssertTrue(app.staticTexts["lastRanked"].waitForExistence(timeout: 10))
        let all = app.buttons["allChecks"]
        for _ in 0..<8 where !(all.exists && all.isHittable) {
            app.swipeUp(velocity: .slow)
            if app.staticTexts["Ranked in 6 of 12 checks"].isHittable { shot("demo-19-history") }
        }
        XCTAssertTrue(app.staticTexts["Ranked in 6 of 12 checks"].exists)
        shot("demo-20-timeline")
        all.tap()
        XCTAssertTrue(app.navigationBars["All checks"].waitForExistence(timeout: 10))
        XCTAssertEqual(app.descendants(matching: .any).matching(identifier: "check").count, 12)
        shot("demo-21-all-checks")
        checkTargets("All checks")
    }

    func testOtherNumbers() {
        app.launchArguments = ["-demo", "-tab", "overview", "-metric", "revenue", "-period", "7"]
        app.launch()
        XCTAssertTrue(app.descendants(matching: .any)["chart"].firstMatch.waitForExistence(timeout: 30))
        shot("demo-07-revenue-week")
    }

    func testLargeText() {
        app.launchArguments += ["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityL"]
        app.launch()
        XCTAssertTrue(app.descendants(matching: .any)["chart"].firstMatch.waitForExistence(timeout: 30))
        shot("demo-08-large-text")
        checkTargets("Large text")
    }
}
