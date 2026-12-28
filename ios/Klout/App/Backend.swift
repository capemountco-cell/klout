import CryptoKit
import Foundation

struct BackendError: LocalizedError {
    let status: Int
    let code: String?
    let message: String
    var errorDescription: String? { message }
    var isMissingSearchKey: Bool { code == "no_key" }
    /// The day's searches are used up, so asking again won't help.
    var isSearchLimit: Bool { code == "limit" }
}

/// The private key to this iPhone's own account. Made by the app, kept in the
/// Keychain and never shown.
struct Credentials: Codable, Equatable {
    var handle: String
    var pin: String
}

/// Talks to Supabase: sign-in, tables, database functions and Edge Functions.
actor Backend {
    static let shared = Backend()

    private struct Session: Codable {
        let accessToken: String
        let refreshToken: String
        let expiresAt: Date
    }
    private struct TokenReply: Decodable {
        let access_token: String
        let refresh_token: String
        let expires_in: Double
    }
    private struct ErrorReply: Decodable {
        let message: String?, msg: String?, error: String?, error_description: String?
        let code: String?, error_code: String?
        enum Keys: String, CodingKey { case message, msg, error, error_description, code, error_code }
        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: Keys.self)
            func text(_ k: Keys) -> String? { try? c.decode(String.self, forKey: k) }
            message = text(.message); msg = text(.msg); error = text(.error); error_description = text(.error_description)
            code = text(.code); error_code = text(.error_code)
        }
    }

    private var session: Session?
    private var signingIn: Task<Session, Error>?
    private let http: URLSession = {
        let c = URLSessionConfiguration.ephemeral
        c.timeoutIntervalForRequest = 90 // a full top-100 rank check takes a while
        return URLSession(configuration: c)
    }()

    // MARK: Access

    private nonisolated var credentials: Credentials? { Keychain.load("credentials") }

    private func store(_ s: Session) {
        session = s
        Keychain.save(s, for: "session")
    }

    private func token() async throws -> String {
        if session == nil { session = Keychain.load("session") }
        if let session, session.expiresAt > Date().addingTimeInterval(60) { return session.accessToken }
        // One sign-in at a time, however many screens are loading.
        if let signingIn { return try await signingIn.value.accessToken }
        let task = Task { try await self.renew() }
        signingIn = task
        defer { signingIn = nil }
        let s = try await task.value
        store(s)
        return s.accessToken
    }

    private func renew() async throws -> Session {
        if let refresh = session?.refreshToken {
            do {
                return try await tokenRequest("refresh_token", ["refresh_token": refresh])
            } catch let e as BackendError where e.status == 400 || e.status == 401 || e.status == 403 {
                // Expired session: fall through to the saved credentials.
            }
        }
        if let credentials { return try await passwordSignIn(credentials) }
        // First launch: a private account of its own, no sign-up needed.
        let new = Credentials(handle: Access.randomHandle(), pin: Access.randomPin())
        _ = try await send("POST", "/functions/v1/klout-account", body: ["handle": new.handle, "pin": new.pin], token: nil)
        Keychain.save(new, for: "credentials")
        return try await passwordSignIn(new)
    }

    private func passwordSignIn(_ c: Credentials) async throws -> Session {
        do {
            return try await tokenRequest("password", ["email": "\(c.handle)@device.local", "password": c.pin])
        } catch let e as BackendError where e.status == 400 {
            throw BackendError(status: 400, code: "bad_login", message: "Klout couldn't open this iPhone's data. Try again.")
        }
    }

    private func tokenRequest(_ grant: String, _ body: [String: String]) async throws -> Session {
        let data = try await send("POST", "/auth/v1/token?grant_type=\(grant)", body: body, token: nil)
        let r = try JSONDecoder().decode(TokenReply.self, from: data)
        return Session(accessToken: r.access_token, refreshToken: r.refresh_token, expiresAt: Date().addingTimeInterval(r.expires_in))
    }

    // MARK: Requests

    private func send(_ method: String, _ path: String, body: [String: Any]?, token: String?, prefer: String? = nil) async throws -> Data {
        guard let url = URL(string: Config.supabaseURL + path) else { throw BackendError(status: 0, code: nil, message: "Bad request") }
        var r = URLRequest(url: url)
        r.httpMethod = method
        r.setValue(Config.publishableKey, forHTTPHeaderField: "apikey")
        r.setValue("application/json", forHTTPHeaderField: "Content-Type")
        if let token { r.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization") }
        if let prefer { r.setValue(prefer, forHTTPHeaderField: "Prefer") }
        if let body { r.httpBody = try JSONSerialization.data(withJSONObject: body) }

        let (data, response) = try await http.data(for: r)
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard (200..<300).contains(status) else {
            let e = try? JSONDecoder().decode(ErrorReply.self, from: data)
            let text = e?.message ?? e?.msg ?? e?.error_description ?? e?.error
            throw BackendError(status: status, code: e?.code ?? e?.error_code,
                               message: status >= 500 && text == nil ? "Klout's server had a problem. Try again." : text ?? "Request failed (\(status))")
        }
        return data
    }

    private func authorized(_ method: String, _ path: String, body: [String: Any]? = nil, prefer: String? = nil) async throws -> Data {
        do {
            return try await send(method, path, body: body, token: try await token(), prefer: prefer)
        } catch let e as BackendError where e.status == 401 {
            // Revoked early: drop the token and sign in again once.
            session = nil
            Keychain.delete("session")
            return try await send(method, path, body: body, token: try await token(), prefer: prefer)
        }
    }

    private func query(_ items: [String: String]) -> String {
        var c = URLComponents()
        c.queryItems = items.map { URLQueryItem(name: $0.key, value: $0.value) }
        // PostgREST reads a bare "+" as a space.
        return (c.percentEncodedQuery ?? "").replacingOccurrences(of: "+", with: "%2B")
    }

    func select<T: Decodable>(_ table: String, _ items: [String: String]) async throws -> [T] {
        try JSONDecoder.klout.decode([T].self, from: try await authorized("GET", "/rest/v1/\(table)?\(query(items))"))
    }

    func insert<T: Decodable>(_ table: String, _ row: [String: Any], returning columns: String) async throws -> T {
        let data = try await authorized("POST", "/rest/v1/\(table)?\(query(["select": columns]))", body: row, prefer: "return=representation")
        guard let first = try JSONDecoder.klout.decode([T].self, from: data).first else {
            throw BackendError(status: 0, code: nil, message: "Nothing was saved")
        }
        return first
    }

    func update(_ table: String, id: UUID, _ values: [String: Any]) async throws {
        _ = try await authorized("PATCH", "/rest/v1/\(table)?id=eq.\(id.uuidString.lowercased())", body: values)
    }

    func delete(_ table: String, id: UUID) async throws {
        _ = try await authorized("DELETE", "/rest/v1/\(table)?id=eq.\(id.uuidString.lowercased())")
    }

    func rpc<T: Decodable>(_ name: String, _ args: [String: Any] = [:]) async throws -> T {
        try JSONDecoder.klout.decode(T.self, from: try await authorized("POST", "/rest/v1/rpc/\(name)", body: args))
    }

    private func call(_ name: String, _ args: [String: Any]) async throws {
        _ = try await authorized("POST", "/rest/v1/rpc/\(name)", body: args)
    }

    private func function(_ name: String, body: [String: Any]) async throws {
        _ = try await authorized("POST", "/functions/v1/\(name)", body: body)
    }

    // MARK: Sites

    private static let siteColumns = "id,name,domain,currency,allowed_hosts,last_event_at,created_at,klout_tracking_keys(public_key,revoked_at)"

    func sites() async throws -> [Site] {
        let _: UUID = try await rpc("klout_ensure_workspace")
        return try await select("klout_sites", ["select": Self.siteColumns, "rank_only": "is.false", "order": "created_at.asc"])
    }

    private func randomKey(_ prefix: String) -> String {
        prefix + "_" + (0..<16).map { _ in String(format: "%02x", Int.random(in: 0...255)) }.joined()
    }

    private func hashed(_ secret: String) -> [String: Any] {
        ["_secret_hash": SHA256.hash(data: Data(secret.utf8)).map { String(format: "%02x", $0) }.joined(),
         "_secret_hint": "\(secret.prefix(7))…\(secret.suffix(4))"]
    }

    func addSite(name: String, host: String, currency: String) async throws -> UUID {
        struct Row: Decodable { let id: UUID }
        let workspace: UUID = try await rpc("klout_ensure_workspace")
        let row: Row = try await insert("klout_sites", [
            "workspace_id": workspace.uuidString, "name": name, "domain": host, "currency": currency,
            "allowed_hosts": [host], "timezone": TimeZone.current.identifier,
        ], returning: "id")
        do {
            try await call("klout_create_tracking_key", ["_site_id": row.id.uuidString, "_public_key": randomKey("rv")]
                .merging(hashed(randomKey("rvs"))) { $1 })
        } catch {
            // A site without a key can't be tracked, so don't leave one behind.
            try? await delete("klout_sites", id: row.id)
            throw error
        }
        return row.id
    }

    /// Replaces the revenue secret and returns it; it can't be read back later.
    func newRevenueSecret(site: UUID) async throws -> String {
        let secret = randomKey("rvs")
        try await call("klout_rotate_revenue_secret", ["_site_id": site.uuidString].merging(hashed(secret)) { $1 })
        return secret
    }

    func addGoal(site: UUID, name: String, matchType: String, op: String, value: String) async throws {
        struct Row: Decodable { let id: UUID }
        let goal: Row = try await insert("klout_goals", ["site_id": site.uuidString, "name": name, "kind": matchType], returning: "id")
        do {
            let _: Row = try await insert("klout_goal_rules", ["goal_id": goal.id.uuidString, "match_type": matchType, "operator": op, "value": value], returning: "id")
        } catch {
            try? await delete("klout_goals", id: goal.id)
            throw error
        }
    }

    // MARK: Figures

    /// Three months of days per site, which the insights are worked out from.
    func insightDays(sites: [Site]) async throws -> [SiteInsightDays] {
        try await rpc("klout_insight_series", ["_site_ids": sites.map(\.id.uuidString), "_days": 90, "_tz": Self.zone])
    }

    func segments(of i: Insight) async throws -> [InsightSegment] {
        try await rpc("klout_insight_segments", ["_site_id": i.siteId.uuidString, "_day": i.day, "_span": i.measure.span, "_money": i.measure == .revenue, "_up": i.up, "_tz": Self.zone])
    }

    /// Days begin and end where the phone is.
    private static var zone: String { TimeZone.autoupdatingCurrent.identifier }

    func overview(sites: [Site], period: Period, currency: String) async throws -> Overview {
        let now = Date()
        let ids = sites.map(\.id.uuidString)
        let start = period.start(now: now), end = period.end(now: now), before = period.previousStart(now: now), beforeEnd = period.previousEnd(now: now)
        @Sendable func totals(_ from: Date, _ to: Date) async throws -> Totals {
            try await rpc("klout_stats_totals", ["_site_ids": ids, "_from": PostgresDate.string(from), "_to": PostgresDate.string(to)])
        }
        @Sendable func visitors(_ from: Date, _ to: Date) async throws -> [UUID: Int] {
            struct Row: Decodable { let siteId: UUID; let visitors: Int }
            let rows: [Row] = try await rpc("klout_site_visitors", ["_site_ids": ids, "_from": PostgresDate.string(from), "_to": PostgresDate.string(to)])
            return Dictionary(uniqueKeysWithValues: rows.map { ($0.siteId, $0.visitors) })
        }
        @Sendable func breakdown(_ d: Dimension) async throws -> (String, [BreakdownRow]) {
            (d.rawValue, try await rpc("klout_stats_breakdown", [
                "_site_ids": ids, "_from": PostgresDate.string(start), "_to": PostgresDate.string(end), "_dimension": d.rawValue, "_limit": 8,
            ]))
        }
        @Sendable func stretch(_ from: Date, _ to: Date) async throws -> [SiteSeries] {
            if period.isDay {
                return try await rpc("klout_portfolio_hourly", ["_site_ids": ids, "_from": PostgresDate.string(from), "_to": PostgresDate.string(to), "_tz": Self.zone])
            }
            return try await rpc("klout_portfolio_daily", ["_site_ids": ids, "_from": Period.day(from), "_to": Period.day(to), "_tz": Self.zone])
        }
        // Hours that haven't come yet aren't zeros.
        async let latest = stretch(start, min(end, now))
        async let earlier = stretch(before, beforeEnd)
        async let current = totals(start, end)
        async let previous = totals(before, beforeEnd)
        async let source = breakdown(.source)
        async let page = breakdown(.page)
        async let country = breakdown(.country)
        async let device = breakdown(.device)
        async let goal = breakdown(.goal)

        let currencies = Dictionary(uniqueKeysWithValues: sites.map { ($0.id, $0.currency) })
        let series = SiteSeries.join(try await earlier, try await latest)
        let points = Series.combine(series, currencies: currencies, currency: currency)
        let first = Period.day(start)
        let split = (points.filter { $0.day >= first }, points.filter { $0.day < first })
        let t = try await current
        let each = sites.count > 1 ? SiteFigures.split(series, from: first, visitors: try await visitors(start, end), before: try await visitors(before, beforeEnd)) : nil
        return Overview(
            points: split.0,
            current: Summary(points: split.0, visitors: t.visitors),
            previous: Summary(points: split.1, visitors: try await previous.visitors),
            totals: t,
            breakdowns: Dictionary(uniqueKeysWithValues: try await [source, page, country, device, goal]),
            currency: currency,
            mixedCurrency: Set(currencies.values).count > 1,
            loadedAt: now,
            before: split.1,
            sites: each)
    }

    func live(sites: [Site]) async throws -> LiveSnapshot {
        try await rpc("klout_stats_live", ["_site_ids": sites.map(\.id.uuidString)])
    }

    func presence(sites: [Site]) async throws -> [SitePresence] {
        try await rpc("klout_site_presence", ["_site_ids": sites.map(\.id.uuidString)])
    }

    /// The site a path was last viewed on.
    func pageSite(sites: [Site], path: String) async throws -> UUID? {
        try await rpc("klout_page_site", ["_site_ids": sites.map(\.id.uuidString), "_path": path])
    }

    // MARK: Posts on X

    func mentionTerms() async throws -> [MentionTerm] {
        try await select("klout_mention_terms", ["select": "id,site_id,term,last_error,last_checked_at", "order": "created_at.asc"])
    }

    func addMentionTerm(site: UUID, term: String) async throws -> UUID {
        struct Row: Decodable { let id: UUID }
        do {
            let row: Row = try await insert("klout_mention_terms", ["site_id": site.uuidString, "term": term], returning: "id")
            return row.id
        } catch let e as BackendError where e.status == 409 {
            throw BackendError(status: 409, code: e.code, message: "You're already following that phrase")
        }
    }

    func findMentions(_ term: UUID) async throws {
        try await function("klout-mentions", body: ["termId": term.uuidString.lowercased()])
    }

    func mentionDays(sites: [Site], period: Period) async throws -> [MentionDay] {
        let now = Date()
        return try await rpc("klout_mentions_daily", ["_site_ids": sites.map(\.id.uuidString), "_from": PostgresDate.string(period.start(now: now)), "_to": PostgresDate.string(period.end(now: now)), "_tz": Self.zone])
    }

    /// One day's posts, most seen first.
    func mentions(sites: [Site], day: String) async throws -> [Mention] {
        try await rpc("klout_mentions_list", ["_site_ids": sites.map(\.id.uuidString), "_day": day, "_limit": 100, "_tz": Self.zone])
    }

    // MARK: Rankings

    func keywords() async throws -> [Keyword] {
        try await select("klout_keywords", [
            "select": "id,site_id,keyword,domain,country,language,alert_threshold,last_position,previous_position,best_position,last_url,last_error,last_checked_at,boost_until,compared,last_seen_in,last_searches,ranked_position,ranked_at",
            "order": "created_at.asc",
        ])
    }

    func addKeyword(site: UUID, keyword: String, domain: String, country: String, language: String, threshold: Int) async throws -> UUID {
        struct Row: Decodable { let id: UUID }
        do {
            let row: Row = try await insert("klout_keywords", [
                "site_id": site.uuidString, "keyword": keyword, "domain": domain, "country": country, "language": language, "alert_threshold": threshold,
            ], returning: "id")
            return row.id
        } catch let e as BackendError where e.status == 409 {
            throw BackendError(status: 409, code: e.code, message: "You're already tracking that keyword")
        }
    }

    /// Where keywords for an address belong. It doesn't have to be one of your websites.
    func trackDomain(_ domain: String) async throws -> UUID {
        try await rpc("klout_track_domain", ["_domain": domain])
    }

    func autoCheck() async throws -> Bool {
        struct Row: Decodable { let on: Bool; enum CodingKeys: String, CodingKey { case on = "auto_check" } }
        let id: UUID = try await rpc("klout_ensure_workspace")
        let rows: [Row] = try await select("klout_workspaces", ["select": "auto_check", "id": "eq.\(id.uuidString.lowercased())"])
        return rows.first?.on ?? true
    }

    func setAutoCheck(_ on: Bool) async throws {
        let id: UUID = try await rpc("klout_ensure_workspace")
        try await update("klout_workspaces", id: id, ["auto_check": on])
    }

    /// Every 3 hours for the next 72, or back to daily. Returns when it ends.
    func setBoost(_ keyword: UUID, on: Bool) async throws -> Date? {
        try await rpc("klout_set_boost", ["_keyword_id": keyword.uuidString.lowercased(), "_on": on])
    }

    func checkRank(_ keyword: UUID) async throws {
        try await function("klout-rank", body: ["keywordId": keyword.uuidString.lowercased()])
    }

    func history(_ keyword: UUID) async throws -> [RankCheck] {
        #if DEBUG
        if Demo.on { return Demo.checks }
        #endif
        let rows: [RankCheck] = try await select("klout_rank_checks", [
            "select": "id,position,depth,checked_at,seen_in,searches", "keyword_id": "eq.\(keyword.uuidString.lowercased())", "order": "checked_at.desc", "limit": "300",
        ])
        return rows.reversed()
    }

    func alerts(after id: Int = 0, limit: Int = 20) async throws -> [RankAlert] {
        try await select("klout_rank_alerts", [
            "select": "id,kind,from_position,to_position,created_at,klout_keywords(keyword,domain)", "id": "gt.\(id)", "order": "id.desc", "limit": "\(limit)",
        ])
    }
}
