import XCTest

/// Walks through the real app against the real backend: no account, add a site,
/// receive a visit and a sale, track a keyword, relaunch, delete the site.
/// Creates throwaway data, so CI only runs it when asked (see ios.yml).
final class LiveFlowTests: XCTestCase {
    private let collector = "https://qxicmbqqyedtggaowvrr.supabase.co/functions/v1/klout-collect"

    override func setUp() { continueAfterFailure = false }

    private func shot(_ name: String) {
        let a = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        a.name = name
        a.lifetime = .keepAlways
        add(a)
    }

    @discardableResult
    private func post(_ path: String, _ body: [String: Any], _ headers: [String: String]) throws -> Int {
        var r = URLRequest(url: URL(string: "\(collector)/\(path)")!)
        r.httpMethod = "POST"
        r.httpBody = try JSONSerialization.data(withJSONObject: body)
        headers.forEach { r.setValue($1, forHTTPHeaderField: $0) }
        var status = 0
        let done = expectation(description: path)
        URLSession.shared.dataTask(with: r) { _, response, _ in
            status = (response as? HTTPURLResponse)?.statusCode ?? 0
            done.fulfill()
        }.resume()
        wait(for: [done], timeout: 30)
        return status
    }

    func testWholeFlow() throws {
        let app = XCUIApplication()
        app.launch()
        func tab(_ name: String) { app.buttons["tab-\(name)"].tap() }
        /// Scrolls until it can be tapped clear of the bar at the bottom.
        func reach(_ e: XCUIElement) {
            app.reveal(e)
        }
        XCTAssertTrue(app.buttons["Add your website"].waitForExistence(timeout: 60), "opens without an account")
        shot("01-welcome")

        app.buttons["Add your website"].tap()
        let domain = app.textFields["domain"]
        XCTAssertTrue(domain.waitForExistence(timeout: 10))
        domain.tap()
        domain.typeText("xtube.fit")
        shot("02-add-site")
        app.buttons["submit"].tap()

        // Lands on the new site's snippet.
        let code = app.staticTexts.matching(NSPredicate(format: "label CONTAINS 'data-key='")).firstMatch
        XCTAssertTrue(code.waitForExistence(timeout: 15))
        let key = try XCTUnwrap(code.label.components(separatedBy: "data-key=\"").last?.components(separatedBy: "\"").first)
        shot("03-site")

        app.buttons["editSite"].tap()
        let sales = app.buttons["fold-sales"], create = app.buttons["Create a new secret"]
        XCTAssertTrue(sales.waitForExistence(timeout: 10))
        reach(sales)
        sales.tap()
        XCTAssertTrue(create.waitForExistence(timeout: 5))
        reach(create)
        shot("04-site-more")
        create.tap()
        app.buttons["Create secret"].firstMatch.tap()
        let secretText = app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'rvs_'")).firstMatch
        XCTAssertTrue(secretText.waitForExistence(timeout: 15))
        let secret = secretText.label

        let sources = ["google", "newsletter", "x.com", "google", "direct"], pages = ["/", "/pricing", "/blog/launch", "/", "/pricing"]
        let zones = ["America/New_York", "Europe/London", "America/New_York", "Asia/Tokyo", "Europe/Paris"]
        let agent = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1"
        for i in 0..<5 {
            XCTAssertEqual(try post("collect", [
                "key": key, "vid": "visitor-\(i)", "sid": "session-\(i)", "eid": "event-\(i)-\(UUID().uuidString)", "type": "pageview", "path": pages[i],
                "utm": sources[i] == "direct" ? [:] : ["source": sources[i], "medium": "test"], "device": i % 2 == 0 ? "mobile" : "desktop", "tz": zones[i],
            ], ["Origin": "https://xtube.fit", "User-Agent": agent, "Content-Type": "text/plain"]), 200)
        }
        XCTAssertEqual(try post("revenue", ["key": key, "orderId": "1", "amountMinor": 4900, "currency": "USD", "anonId": "visitor-1"],
                                ["x-revenue-secret": secret, "Content-Type": "application/json"]), 200)

        expectation(for: NSPredicate(format: "label CONTAINS 'Working'"), evaluatedWith: app.buttons["fold-code"])
        waitForExpectations(timeout: 30) // The first visit is noticed without asking.
        app.buttons["Cancel"].tap()
        XCTAssertTrue(app.buttons["metric-revenue"].waitForExistence(timeout: 20), "figures take the code's place")
        app.navigationBars.buttons.firstMatch.tap()
        let site = app.buttons["siteRow"].firstMatch
        XCTAssertTrue(site.waitForExistence(timeout: 10))
        expectation(for: NSPredicate(format: "label CONTAINS '5 visitors'"), evaluatedWith: site)
        waitForExpectations(timeout: 30)
        shot("05-sites")
        site.tap()
        let revenue = app.buttons["metric-revenue"]
        XCTAssertTrue(revenue.waitForExistence(timeout: 20))
        expectation(for: NSPredicate(format: "label CONTAINS '49.00'"), evaluatedWith: revenue)
        waitForExpectations(timeout: 30)
        XCTAssertTrue(app.buttons["metric-visitors"].label.contains("5"))
        shot("06-overview")
        reach(app.buttons["metric-visitors"])
        app.buttons["metric-visitors"].tap()
        shot("07-overview-visitors")
        app.swipeUp()
        XCTAssertTrue(app.staticTexts["newsletter"].waitForExistence(timeout: 10))
        shot("08-breakdown")

        // Follow a phrase on X. Whether posts come back depends on the search service.
        let follow = app.buttons["Follow a phrase on X"]
        // It can start out behind the bar at the bottom, or above the screen.
        reach(follow)
        follow.tap()
        XCTAssertTrue(app.textFields["phrase"].waitForExistence(timeout: 10))
        app.buttons["xtube"].firstMatch.tap()
        shot("08-follow")
        app.buttons["submit"].tap()
        XCTAssertTrue(follow.waitForNonExistence(timeout: 30), "the phrase is saved")

        app.buttons["part-live"].tap()
        XCTAssertTrue(app.staticTexts["liveVisitors"].waitForExistence(timeout: 20))
        XCTAssertEqual(app.staticTexts["liveVisitors"].label, "5")
        shot("09-live")
        // A page opens inside the app, and looking at it isn't a visit.
        let home = app.buttons["page"].firstMatch
        reach(home)
        home.tap()
        XCTAssertTrue(app.buttons["Close page"].waitForExistence(timeout: 20))
        XCTAssertTrue(app.webViews.firstMatch.waitForExistence(timeout: 20))
        _ = app.webViews.staticTexts.firstMatch.waitForExistence(timeout: 20)
        shot("09b-page")
        app.buttons["Close page"].tap()

        app.buttons["part-google"].tap()
        XCTAssertTrue(app.buttons["Track a keyword"].waitForExistence(timeout: 20))
        app.buttons["Track a keyword"].tap()
        let keyword = app.textFields["keyword"]
        XCTAssertTrue(keyword.waitForExistence(timeout: 10))
        keyword.tap()
        keyword.typeText("xtube")
        shot("10-add-keyword")
        app.buttons["submit"].tap()
        let row = app.buttons["keywordRow"].firstMatch
        XCTAssertTrue(row.waitForExistence(timeout: 20))
        expectation(for: NSPredicate(format: "label MATCHES %@", ".*(#[0-9]+|100\\+).*"), evaluatedWith: row)
        waitForExpectations(timeout: 60)
        shot("11-rankings")
        row.tap()
        XCTAssertTrue(app.staticTexts["History"].waitForExistence(timeout: 15))
        app.switches["boost"].firstMatch.tap()
        XCTAssertTrue(app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'Until '")).firstMatch.waitForExistence(timeout: 20), "3-hour checks turn on")
        shot("12-keyword")

        app.navigationBars.buttons.firstMatch.tap()
        XCTAssertTrue(app.buttons["part-google"].waitForExistence(timeout: 10))
        tab("rankings")
        XCTAssertTrue(app.buttons["domain"].firstMatch.waitForExistence(timeout: 15))
        // Any address, without adding it as a website.
        app.buttons["Add keyword"].tap()
        XCTAssertTrue(keyword.waitForExistence(timeout: 10))
        keyword.tap()
        keyword.typeText("wikipedia")
        app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Website, '")).firstMatch.tap()
        XCTAssertTrue(app.buttons["Another website"].waitForExistence(timeout: 10))
        app.buttons["Another website"].tap()
        let address = app.textFields["address"]
        XCTAssertTrue(address.waitForExistence(timeout: 10))
        address.tap()
        address.typeText("https://www.wikipedia.org/")
        shot("11b-any-website")
        app.buttons["submit"].tap()
        let other = app.buttons.matching(NSPredicate(format: "identifier == 'keywordRow' AND label CONTAINS 'wikipedia'")).firstMatch
        XCTAssertTrue(other.waitForExistence(timeout: 30))
        expectation(for: NSPredicate(format: "label MATCHES %@", ".*(#[0-9]+|100\\+).*"), evaluatedWith: other)
        waitForExpectations(timeout: 60)
        shot("11c-tracked")
        tab("sites")
        tab("sites")
        XCTAssertTrue(app.buttons["siteRow"].firstMatch.waitForExistence(timeout: 10))
        XCTAssertEqual(app.buttons.matching(identifier: "siteRow").count, 1, "a tracked address isn't one of your sites")
        tab("rankings")
        let grip = other.coordinate(withNormalizedOffset: CGVector(dx: 0.8, dy: 0.5))
        grip.press(forDuration: 0.05, thenDragTo: grip.withOffset(CGVector(dx: -150, dy: 0)))
        XCTAssertTrue(app.buttons["deleteRow"].waitForExistence(timeout: 10))
        app.buttons["deleteRow"].tap()
        XCTAssertTrue(other.waitForNonExistence(timeout: 20))

        tab("activity")
        shot("12b-activity")
        tab("sites")
        tab("sites")
        XCTAssertTrue(app.buttons["Settings"].waitForExistence(timeout: 10))
        app.buttons["Settings"].tap()
        XCTAssertTrue(app.switches["notify"].firstMatch.waitForExistence(timeout: 10))
        let auto = app.switches["autoCheck"].firstMatch
        expectation(for: NSPredicate(format: "isEnabled == true AND value == '1'"), evaluatedWith: auto)
        waitForExpectations(timeout: 20) // On from the start, as saved on the server.
        auto.tap()
        expectation(for: NSPredicate(format: "value == '0'"), evaluatedWith: auto)
        waitForExpectations(timeout: 10)
        XCTAssertEqual(app.staticTexts.matching(NSPredicate(format: "label CONTAINS 'PIN'")).count, 0, "nothing asks for a PIN")
        shot("13-settings")

        // A relaunch must come back to the same workspace.
        app.terminate()
        app.launch()
        XCTAssertTrue(app.buttons["tab-sites"].waitForExistence(timeout: 30))
        tab("sites")
        XCTAssertTrue(app.buttons["siteRow"].firstMatch.waitForExistence(timeout: 30))
        XCTAssertTrue(app.buttons["siteRow"].firstMatch.label.contains("xtube.fit"))
        let status = app.buttons["siteRow"].firstMatch.label
        XCTAssertTrue(status.contains(" online") || status.contains("Last visit"), "the visit shows on the list")
        app.buttons["siteRow"].firstMatch.tap()
        XCTAssertTrue(app.buttons["editSite"].waitForExistence(timeout: 10))
        app.buttons["editSite"].tap()
        let remove = app.buttons["Delete website"].firstMatch
        XCTAssertTrue(remove.waitForExistence(timeout: 10))
        for _ in 0..<8 where !remove.isHittable { app.swipeUp() }
        remove.tap()
        // The confirmation has a button with the same name.
        let confirm = app.sheets.buttons["Delete website"].firstMatch
        XCTAssertTrue(confirm.waitForExistence(timeout: 10))
        confirm.tap()
        XCTAssertTrue(app.buttons["Add your website"].waitForExistence(timeout: 30))
    }
}
