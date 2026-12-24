import XCTest

/// Walks through the real app against the real backend: no account, add a site,
/// receive a visit and a sale, track a keyword, save a handle, reopen it.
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
        let tabs = app.tabBars.buttons
        XCTAssertTrue(tabs["Overview"].waitForExistence(timeout: 60), "opens without an account")
        shot("01-first-launch")

        app.buttons["Add a website"].firstMatch.tap()
        let domain = app.textFields["domain"]
        XCTAssertTrue(domain.waitForExistence(timeout: 10))
        domain.tap()
        domain.typeText("xtube.fit")
        app.textFields["siteName"].tap()
        app.textFields["siteName"].typeText("xtube.fit")
        app.buttons["Save"].tap()
        let row = app.staticTexts["xtube.fit"].firstMatch
        XCTAssertTrue(row.waitForExistence(timeout: 30))
        row.tap()

        let code = app.staticTexts.matching(NSPredicate(format: "label CONTAINS 'data-key='")).firstMatch
        XCTAssertTrue(code.waitForExistence(timeout: 15))
        let key = try XCTUnwrap(code.label.components(separatedBy: "data-key=\"").last?.components(separatedBy: "\"").first)
        shot("02-site")

        app.swipeUp()
        let create = app.buttons["Create a new secret"]
        XCTAssertTrue(create.waitForExistence(timeout: 5))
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

        tabs["Overview"].tap()
        let revenue = app.buttons["metric-revenue"]
        XCTAssertTrue(revenue.waitForExistence(timeout: 20))
        app.swipeDown()
        expectation(for: NSPredicate(format: "label CONTAINS '49.00'"), evaluatedWith: revenue)
        waitForExpectations(timeout: 30)
        XCTAssertTrue(app.buttons["metric-visitors"].label.contains("5"))
        shot("03-overview")
        app.buttons["metric-visitors"].tap()
        app.swipeUp()
        XCTAssertTrue(app.staticTexts["newsletter"].waitForExistence(timeout: 10))
        shot("04-breakdown")

        tabs["Live"].tap()
        XCTAssertTrue(app.staticTexts["liveVisitors"].waitForExistence(timeout: 20))
        XCTAssertEqual(app.staticTexts["liveVisitors"].label, "5")
        shot("05-live")

        tabs["Rankings"].tap()
        app.buttons["Add a keyword"].tap()
        let keyword = app.textFields["keyword"]
        XCTAssertTrue(keyword.waitForExistence(timeout: 10))
        keyword.tap()
        keyword.typeText("xtube")
        shot("06-add-keyword")
        app.buttons["Add"].tap()
        let ranked = app.staticTexts.matching(NSPredicate(format: "label MATCHES %@", ".*(#[0-9]+|100\\+).*")).firstMatch
        let rankedRow = app.buttons.matching(NSPredicate(format: "label MATCHES %@", ".*(#[0-9]+|100\\+).*")).firstMatch
        XCTAssertTrue(ranked.waitForExistence(timeout: 45) || rankedRow.exists, "Google position arrives")
        shot("07-rankings")
        app.staticTexts.matching(NSPredicate(format: "label CONTAINS 'xtube'")).firstMatch.tap()
        XCTAssertTrue(app.staticTexts["History"].waitForExistence(timeout: 15))
        let boost = app.switches["boost"].firstMatch
        for _ in 0..<3 where !boost.isHittable { app.swipeUp() }
        boost.coordinate(withNormalizedOffset: CGVector(dx: 0.93, dy: 0.5)).tap()
        XCTAssertTrue(app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'Until '")).firstMatch.waitForExistence(timeout: 20), "3-hour checks turn on")
        shot("08-keyword")

        tabs["Settings"].tap()
        XCTAssertTrue(app.switches["Ranking changes"].firstMatch.waitForExistence(timeout: 10))
        XCTAssertEqual(app.staticTexts.matching(NSPredicate(format: "label CONTAINS 'PIN'")).count, 0, "nothing asks for a PIN")
        shot("09-settings")

        // A relaunch must come back to the same workspace.
        app.terminate()
        app.launch()
        tabs["Sites"].tap()
        XCTAssertTrue(app.staticTexts["xtube.fit"].firstMatch.waitForExistence(timeout: 30))
        app.staticTexts["xtube.fit"].firstMatch.tap()
        app.swipeUp()
        app.swipeUp()
        app.buttons["Delete website"].firstMatch.tap()
        app.buttons.matching(identifier: "Delete website").allElementsBoundByIndex.last?.tap()
        XCTAssertTrue(app.staticTexts["No websites yet"].waitForExistence(timeout: 30))
    }
}
