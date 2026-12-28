import XCTest

/// Walks through the screens with a month of made-up figures, no network, and
/// checks that everything tappable is big enough for a thumb.
final class DemoTests: XCTestCase {
    private var app: XCUIApplication!

    override func setUp() {
        continueAfterFailure = true
        app = XCUIApplication()
        app.launchArguments = ["-demo", "-tab", "sites", "-metric", "visitors", "-period", "30", "-closedDomains", ""]
    }

    private func shot(_ name: String) {
        let a = XCTAttachment(screenshot: app.screenshot())
        a.name = name
        a.lifetime = .keepAlways
        add(a)
    }

    /// Opens the first site, on its traffic.
    private func openSite() -> XCUIElement {
        let row = app.buttons["siteRow"].firstMatch
        XCTAssertTrue(row.waitForExistence(timeout: 90))
        app.reveal(row)
        row.tap()
        let chart = app.descendants(matching: .any)["chart"].firstMatch
        XCTAssertTrue(chart.waitForExistence(timeout: 15))
        return chart
    }

    private func checkTargets(_ screen: String) {
        let bars = app.navigationBars.buttons.allElementsBoundByIndex.map(\.frame)
        // Asking whether something off screen can be tapped is an error, not a no.
        let screenFrame = app.frame
        // The sheet grabber is drawn and sized by iOS. Every sheet has its own Close button too.
        for b in app.buttons.allElementsBoundByIndex where b.exists && b.label != "Sheet Grabber" && screenFrame.contains(CGPoint(x: b.frame.midX, y: b.frame.midY)) && b.isHittable && !bars.contains(b.frame) {
            XCTAssertGreaterThanOrEqual(min(b.frame.width, b.frame.height), 44, "\(screen): “\(b.label)” is too small to tap")
        }
    }

    func testScreens() {
        // A setting given at launch can't be changed while the app runs, and this test changes tabs.
        app.launchArguments = ["-demo", "-metric", "visitors", "-period", "30", "-closedDomains", ""]
        app.launch()
        XCTAssertTrue(app.buttons["latest"].waitForExistence(timeout: 90), "the newest change is on top")
        let chart = openSite()
        shot("demo-01-traffic")
        checkTargets("Traffic")

        let day = app.descendants(matching: .any)["pickedDay"].firstMatch
        app.reveal(day)
        let today = day.label
        app.buttons["Previous day"].tap()
        XCTAssertNotEqual(day.label, today, "the arrows move a day")
        let yesterday = day.label
        app.reveal(chart)
        chart.coordinate(withNormalizedOffset: CGVector(dx: 0.3, dy: 0.5)).tap()
        XCTAssertNotEqual(day.label, yesterday, "a tap on the chart picks a day")
        XCTAssertNotEqual(day.label, today)
        shot("demo-02-day")
        checkTargets("Day")

        app.reveal(chart)
        // The chart mustn't hold on to a swipe: the page has to move with it.
        let before = chart.frame.minY
        // From near its top: its lower part can be behind the bar.
        let grip = chart.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.2))
        grip.press(forDuration: 0, thenDragTo: grip.withOffset(CGVector(dx: 0, dy: -200)), withVelocity: .slow, thenHoldForDuration: 0)
        XCTAssertLessThan(chart.frame.minY, before - 40, "a swipe on the chart scrolls the page")

        // Back to today, which has posts.
        app.reveal(day)
        for _ in 0..<40 where app.buttons["Next day"].isEnabled { app.buttons["Next day"].tap() }
        XCTAssertEqual(day.label, today)
        let post = app.descendants(matching: .any)["post"].firstMatch
        XCTAssertTrue(post.waitForExistence(timeout: 10))
        app.swipeUp()
        shot("demo-03-posts")
        checkTargets("Posts")

        // The other parts of the same page.
        app.buttons["part-google"].tap()
        XCTAssertTrue(app.buttons["keywordRow"].firstMatch.waitForExistence(timeout: 10))
        shot("demo-04a-google")
        checkTargets("Google")
        XCTAssertFalse(app.buttons["part-setup"].exists, "Setup is part of Edit")
        app.buttons["editSite"].tap()
        let code = app.buttons["fold-code"], save = app.buttons["submit"]
        XCTAssertTrue(code.waitForExistence(timeout: 10))
        XCTAssertTrue(code.label.contains("Working"))
        XCTAssertFalse(save.isEnabled, "nothing to save yet")
        shot("demo-04b-edit")
        app.reveal(app.buttons["fold-sales"])
        app.buttons["fold-sales"].tap()
        XCTAssertTrue(app.buttons["Create a new secret"].waitForExistence(timeout: 5), "a section opens")
        shot("demo-04e-edit-sales")
        checkTargets("Edit")
        for _ in 0..<8 where !app.buttons["Delete website"].isHittable { app.swipeUp() }
        XCTAssertTrue(app.buttons["Delete website"].isHittable, "the end can be reached")
        shot("demo-04f-edit-end")
        app.buttons["Cancel"].tap()
        XCTAssertTrue(code.waitForNonExistence(timeout: 10))

        app.buttons["tab-rankings"].tap()
        XCTAssertTrue(app.buttons["keywordRow"].firstMatch.waitForExistence(timeout: 10), "Rankings opens")
        shot("demo-04-rankings")
        checkTargets("Rankings")
        app.buttons["Add keyword"].tap()
        let term = app.textFields["keyword"]
        XCTAssertTrue(term.waitForExistence(timeout: 10))
        shot("demo-04c-add-keyword")
        checkTargets("Add keyword")
        app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Website, '")).firstMatch.tap()
        let another = app.buttons["Another website"]
        XCTAssertTrue(another.waitForExistence(timeout: 10))
        another.tap()
        XCTAssertTrue(app.textFields["address"].waitForExistence(timeout: 10), "any address can be typed")
        shot("demo-04g-any-website")
        checkTargets("Any website")
        app.buttons["Cancel"].tap()
        XCTAssertTrue(term.waitForNonExistence(timeout: 10))

        app.buttons["tab-activity"].tap()
        XCTAssertTrue(app.buttons["alert"].firstMatch.waitForExistence(timeout: 10))
        shot("demo-04d-activity")
        checkTargets("Activity")
        app.buttons["checkStatus"].tap()
        XCTAssertTrue(app.switches["autoCheck"].firstMatch.waitForExistence(timeout: 10), "Activity leads to the switches")
        shot("demo-04h-check-settings")
        checkTargets("Check settings")
        app.buttons["Close"].tap()
        XCTAssertTrue(app.switches["autoCheck"].firstMatch.waitForNonExistence(timeout: 10))
        app.buttons["tab-sites"].tap()
        XCTAssertTrue(app.buttons["part-google"].waitForExistence(timeout: 10), "the site is still open")
        app.buttons["tab-sites"].tap()
        XCTAssertTrue(app.buttons["Settings"].waitForExistence(timeout: 10), "a second tap goes back to every site")
        shot("demo-05-sites")
        checkTargets("Sites")
        app.buttons["Settings"].tap()
        XCTAssertTrue(app.switches["notify"].firstMatch.waitForExistence(timeout: 10))
        shot("demo-06-settings")
        checkTargets("Settings")
    }

    func testAllSites() {
        app.launchArguments.append("-demo-sites")
        app.launch()
        let row = app.buttons["siteRow"].firstMatch
        XCTAssertTrue(row.waitForExistence(timeout: 90))
        let online = app.buttons.matching(NSPredicate(format: "identifier == 'siteRow' AND label CONTAINS '12 users online'")).firstMatch
        XCTAssertTrue(online.waitForExistence(timeout: 10), "a site says how many are on it")
        XCTAssertTrue(app.buttons.matching(NSPredicate(format: "identifier == 'siteRow' AND label CONTAINS '1 user online'")).firstMatch.exists)
        shot("demo-09-all-sites")
        checkTargets("All sites")
        _ = openSite()
        shot("demo-10-one-site")
        checkTargets("One site")
        app.navigationBars.buttons.firstMatch.tap()
        XCTAssertTrue(app.buttons["Settings"].waitForExistence(timeout: 10))
        for _ in 0..<4 { app.swipeUp(velocity: .slow) }
        let last = app.buttons.matching(NSPredicate(format: "identifier == 'siteRow' AND label CONTAINS 'a-much-longer'")).firstMatch
        XCTAssertTrue(last.isHittable, "the last site can be reached")
        shot("demo-10b-all-sites-end")
        // No visit yet, so its page shows the code to paste.
        app.reveal(last)
        last.tap()
        XCTAssertTrue(app.staticTexts["Paste this into your site"].waitForExistence(timeout: 15))
        shot("demo-10c-no-visits")
        checkTargets("No visits")
        app.buttons["editSite"].tap()
        XCTAssertTrue(app.buttons["fold-code"].waitForExistence(timeout: 10))
        XCTAssertTrue(app.buttons["fold-code"].label.contains("Waiting"))
    }

    func testInsights() {
        app.launch()
        let card = app.buttons["insight"].firstMatch
        _ = openSite()
        app.reveal(card)
        shot("demo-11-insights")
        checkTargets("Insights")
        let all = app.buttons["allInsights"]
        app.reveal(all)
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
        XCTAssertTrue(domains.firstMatch.label.contains("flipagram.org"), "the best position is first")
        shot("demo-15-groups")
        let checkAll = app.buttons["checkAll"]
        checkAll.tap()
        let finished = XCTNSPredicateExpectation(predicate: NSPredicate(format: "label == 'All checked'"), object: checkAll)
        XCTAssertEqual(XCTWaiter.wait(for: [finished], timeout: 30), .completed, "one tap checks everything")
        shot("demo-15c-all-checked")
        app.buttons["Biggest climb"].tap()
        let climber = domains.matching(NSPredicate(format: "label CONTAINS 'xtube.fit'")).firstMatch
        let first = XCTNSPredicateExpectation(predicate: NSPredicate { _, _ in domains.firstMatch.label.contains("xtube.fit") }, object: nil)
        XCTAssertEqual(XCTWaiter.wait(for: [first], timeout: 10), .completed, "the biggest climb is first")
        XCTAssertTrue(rows.firstMatch.label.contains("home workout app"))
        shot("demo-15b-climbers")
        app.buttons["Highest rank"].tap()
        all.tap()
        XCTAssertTrue(rows.firstMatch.waitForNonExistence(timeout: 5), "closing all hides the keywords")
        XCTAssertEqual(domains.count, 3)
        shot("demo-16-groups-closed")
        checkTargets("Closed groups")
        climber.tap()
        XCTAssertTrue(rows.firstMatch.waitForExistence(timeout: 5))
        XCTAssertEqual(rows.count, 6, "only that website's keywords")
        shot("demo-17-one-group")
        checkTargets("One group")
        app.terminate()
        app.launch()
        XCTAssertTrue(rows.firstMatch.waitForExistence(timeout: 30))
        XCTAssertEqual(rows.count, 6, "still folded after a restart")
    }

    func testSwipeToDelete() {
        app.launchArguments = ["-demo", "-tab", "rankings", "-closedDomains", ""]
        app.launch()
        let rows = app.buttons.matching(identifier: "keywordRow"), delete = app.buttons["deleteRow"]
        let named = { (name: String) in rows.matching(NSPredicate(format: "label BEGINSWITH %@", name)).firstMatch }
        let row = named("yoga at home"), other = named("free workout videos")
        XCTAssertTrue(row.waitForExistence(timeout: 90))
        XCTAssertEqual(rows.count, 8)
        XCTAssertFalse(delete.exists)
        let swipe = { (e: XCUIElement) in
            let from = e.coordinate(withNormalizedOffset: CGVector(dx: 0.8, dy: 0.5))
            from.press(forDuration: 0.05, thenDragTo: from.withOffset(CGVector(dx: -150, dy: 0)))
        }

        swipe(row)
        XCTAssertTrue(delete.waitForExistence(timeout: 5), "a swipe uncovers Delete")
        XCTAssertEqual(rows.count, 8, "and deletes nothing by itself")
        shot("demo-24-swipe")
        checkTargets("Swiped row")

        // Only one row is open at a time, and a tap on it closes it.
        swipe(other)
        XCTAssertTrue(app.buttons["Delete free workout videos"].waitForExistence(timeout: 5))
        XCTAssertTrue(app.buttons["Delete yoga at home"].waitForNonExistence(timeout: 5))
        other.coordinate(withNormalizedOffset: CGVector(dx: 0.4, dy: 0.5)).tap()
        XCTAssertTrue(delete.waitForNonExistence(timeout: 5), "a tap on the row closes it")

        // Swiping up over the rows still scrolls the page.
        let before = row.frame.minY
        let grip = row.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5))
        grip.press(forDuration: 0.05, thenDragTo: grip.withOffset(CGVector(dx: 0, dy: -200)))
        XCTAssertLessThan(row.frame.minY, before - 20, "rows don't hold on to a scroll")
        app.reveal(row)

        swipe(row)
        XCTAssertTrue(delete.waitForExistence(timeout: 5))
        delete.tap()
        XCTAssertTrue(row.waitForNonExistence(timeout: 10), "the keyword is gone")
        XCTAssertEqual(rows.count, 7)
        // Pulled right, it's checked again.
        app.reveal(other)
        let left = other.coordinate(withNormalizedOffset: CGVector(dx: 0.2, dy: 0.5))
        left.press(forDuration: 0.05, thenDragTo: left.withOffset(CGVector(dx: 150, dy: 0)))
        XCTAssertFalse(delete.exists)
        // A tap still opens a keyword.
        XCTAssertTrue(other.waitForExistence(timeout: 5))
        other.tap()
        XCTAssertTrue(app.descendants(matching: .any)["rankChart"].firstMatch.waitForExistence(timeout: 10))
        XCTAssertTrue(app.buttons["Checked"].waitForExistence(timeout: 10), "a pull to the right checks the ranking")

        app.terminate()
        app.launchArguments += ["-pulled", "free workout videos"]
        app.launch()
        XCTAssertTrue(rows.firstMatch.waitForExistence(timeout: 60))
        shot("demo-24b-pulled")
    }

    func testTodayAndYesterday() {
        app.launchArguments = ["-demo", "-metric", "visitors"]
        app.launch()
        let chart = openSite(), menu = app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Period'")).firstMatch
        menu.tap()
        XCTAssertTrue(app.buttons["Yesterday"].waitForExistence(timeout: 5))
        shot("demo-27-period-menu")
        app.buttons["Yesterday"].tap()
        XCTAssertTrue(app.buttons["Previous hour"].waitForExistence(timeout: 10), "one day is charted by the hour")
        XCTAssertEqual(chart.label, "Visitors and revenue by hour")
        XCTAssertEqual(menu.label, "Period, yesterday")
        let picked = app.descendants(matching: .any)["pickedDay"].firstMatch
        let last = picked.label
        app.buttons["Previous hour"].tap()
        XCTAssertNotEqual(picked.label, last)
        shot("demo-28-yesterday")
        checkTargets("Yesterday")

        menu.tap()
        app.buttons["Today"].tap()
        let today = NSPredicate(format: "label == 'Period, today'")
        XCTAssertEqual(XCTWaiter.wait(for: [expectation(for: today, evaluatedWith: menu)], timeout: 10), .completed)
        XCTAssertFalse(app.buttons["Next hour"].isEnabled, "it ends at this hour")
        XCTAssertNotEqual(picked.label, last)
        shot("demo-29-today")

        // The list of sites has the same menu.
        app.navigationBars.buttons.firstMatch.tap()
        XCTAssertTrue(app.buttons["siteRow"].firstMatch.waitForExistence(timeout: 10))
        XCTAssertEqual(menu.label, "Period, today")
        shot("demo-30-sites-today")
        // Later tests start from the usual period.
        menu.tap()
        app.buttons["Last 30 days"].tap()
    }

    func testVisitorCalendar() {
        app.launchArguments = ["-demo", "-metric", "visitors", "-period", "30"]
        app.launch()
        _ = openSite()
        let month = app.staticTexts["calendarMonth"], back = app.buttons["Previous month"], next = app.buttons["Next month"]
        for _ in 0..<12 where !month.exists { app.swipeUp() }
        XCTAssertTrue(month.waitForExistence(timeout: 10))
        for _ in 0..<4 { app.swipeUp() }
        let days = app.descendants(matching: .any).matching(identifier: "calendarDay")
        let today = days.matching(NSPredicate(format: "label BEGINSWITH 'Today'")).firstMatch
        XCTAssertTrue(today.waitForExistence(timeout: 5))
        XCTAssertFalse(today.label.hasSuffix(" 0 visitors"), "today's visitors are on it: \(today.label)")
        shot("demo-25-calendar")
        checkTargets("Calendar")

        let current = month.label
        XCTAssertFalse(next.isEnabled, "this month is the last")
        app.reveal(back)
        back.tap()
        XCTAssertNotEqual(month.label, current, "the arrow goes back a month")
        XCTAssertTrue(today.waitForNonExistence(timeout: 5))
        XCTAssertGreaterThanOrEqual(days.count, 28)
        shot("demo-26-calendar-before")
        next.tap()
        XCTAssertEqual(month.label, current)
    }

    func testRankTimeline() {
        app.launchArguments = ["-demo", "-tab", "rankings", "-closedDomains", "flipagram.org weheartit.net"]
        app.launch()
        let row = app.buttons.matching(NSPredicate(format: "identifier == 'keywordRow' AND label CONTAINS 'Last #97'")).firstMatch
        XCTAssertTrue(row.waitForExistence(timeout: 90), "a dropped keyword still says when it ranked")
        app.reveal(row)
        shot("demo-18-last-ranked")
        row.tap()
        XCTAssertTrue(app.staticTexts["lastRanked"].waitForExistence(timeout: 10))
        let all = app.buttons["allChecks"]
        app.reveal(app.staticTexts["Ranked in 6 of 12 checks"])
        XCTAssertTrue(app.staticTexts["Ranked in 6 of 12 checks"].exists)
        let ranks = app.descendants(matching: .any)["rankChart"].firstMatch
        app.reveal(ranks)
        let newest = ranks.value as? String
        ranks.coordinate(withNormalizedOffset: CGVector(dx: 0.2, dy: 0.5)).tap()
        XCTAssertNotEqual(ranks.value as? String, newest, "a tap picks a check")
        // The big number follows the finger, and goes back.
        let position = app.staticTexts["position"]
        XCTAssertEqual(position.label, "Google position 100+")
        let hold = { (from: CGFloat, to: CGFloat) in
            ranks.coordinate(withNormalizedOffset: CGVector(dx: from, dy: 0.5)).press(forDuration: 0.5, thenDragTo: ranks.coordinate(withNormalizedOffset: CGVector(dx: to, dy: 0.5)))
        }
        ranks.coordinate(withNormalizedOffset: CGVector(dx: 0.02, dy: 0.5)).tap()
        XCTAssertEqual(position.label, "Google position #34")
        hold(0.1, 0.77)
        XCTAssertEqual(position.label, "Google position #24", "sliding changes it too")
        shot("demo-19-history")
        checkTargets("Picked check")
        app.buttons["showLatest"].tap()
        XCTAssertEqual(position.label, "Google position 100+")
        XCTAssertTrue(app.buttons["showLatest"].waitForNonExistence(timeout: 5))
        shot("demo-19b-latest")
        app.reveal(all)
        shot("demo-20-timeline")
        all.tap()
        XCTAssertTrue(app.navigationBars["All checks"].waitForExistence(timeout: 10))
        XCTAssertEqual(app.descendants(matching: .any).matching(identifier: "check").count, 12)
        shot("demo-21-all-checks")
        checkTargets("All checks")
    }

    func testOtherNumbers() {
        app.launchArguments = ["-demo", "-tab", "sites", "-metric", "revenue", "-period", "7"]
        app.launch()
        _ = openSite()
        shot("demo-07-revenue-week")
    }

    /// The app once froze as a new site's first numbers appeared, but only now and then.
    func testNewSiteOpensEveryTime() {
        continueAfterFailure = false
        app.launchArguments.append("-demo-new")
        app.launch()
        for i in 1...12 {
            _ = openSite()
            app.buttons["metric-revenue"].tap()
            app.buttons["metric-visitors"].tap()
            XCTAssertTrue(app.buttons["metric-visitors"].isSelected, "still answers, round \(i)")
            if i == 1 { shot("demo-22-new-site") }
            app.buttons["part-google"].tap()
            app.buttons["part-traffic"].tap()
            XCTAssertTrue(app.descendants(matching: .any)["chart"].firstMatch.waitForExistence(timeout: 15), "round \(i)")
            app.navigationBars.buttons.firstMatch.tap()
        }
    }

    func testQuarter() {
        app.launchArguments = ["-demo", "-tab", "sites", "-metric", "visitors", "-period", "90"]
        app.launch()
        app.reveal(openSite())
        shot("demo-23-quarter")
    }

    func testLargeText() {
        app.launchArguments += ["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityL"]
        app.launch()
        XCTAssertTrue(app.buttons["siteRow"].firstMatch.waitForExistence(timeout: 90))
        shot("demo-08a-large-text-sites")
        _ = openSite()
        shot("demo-08-large-text")
        checkTargets("Large text")
    }
}

extension XCUIApplication {
    /// Scrolls until the middle of `e` is clear of the header and the bar at the bottom.
    func reveal(_ e: XCUIElement) {
        let height = frame.height, clear = height * 0.25...height * 0.8
        for _ in 0..<12 {
            let y = e.exists ? e.frame.midY : height * 2
            if clear.contains(y), e.isHittable { return }
            // Held at the end, so the page stops where the finger does.
            let distance = min(max(height * 0.5 - y, -height * 0.45), height * 0.45)
            let from = coordinate(withNormalizedOffset: CGVector(dx: 0.97, dy: distance < 0 ? 0.76 : 0.3))
            from.press(forDuration: 0.05, thenDragTo: from.withOffset(CGVector(dx: 0, dy: distance)), withVelocity: .default, thenHoldForDuration: 0.2)
        }
    }
}
