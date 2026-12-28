import Foundation

struct TrackingKey: Codable, Hashable {
    let publicKey: String
    let revokedAt: Date?

    enum CodingKeys: String, CodingKey {
        case publicKey = "public_key", revokedAt = "revoked_at"
    }
}

struct Site: Codable, Identifiable, Hashable {
    let id: UUID
    var name: String
    var domain: String?
    var currency: String
    var allowedHosts: [String]
    var lastEventAt: Date?
    let createdAt: Date
    var keys: [TrackingKey]

    enum CodingKeys: String, CodingKey {
        case id, name, domain, currency
        case allowedHosts = "allowed_hosts", lastEventAt = "last_event_at", createdAt = "created_at"
        case keys = "klout_tracking_keys"
    }

    var trackingKey: String? { keys.first { $0.revokedAt == nil }?.publicKey }
}

/// Who's on a site right now, and when the last visit was.
struct SitePresence: Codable, Equatable {
    let siteId: UUID
    let online: Int
    let lastEventAt: Date?

    /// `online` is nil until it's known.
    static func text(online: Int?, last: Date?, now: Date = Date()) -> String {
        if let online, online > 0 { return online == 1 ? "1 user online" : "\(Format.count(online)) users online" }
        guard let last else { return "No visits yet" }
        if now.timeIntervalSince(last) < 60 { return "Last visit just now" }
        let style = Date.RelativeFormatStyle(presentation: .named)
        return "Last visit \(last.formatted(style))"
    }
}

/// One site's figures for one day, or one hour of it.
struct DailyPoint: Codable, Hashable {
    let day: String
    var visitors = 0
    var sessions = 0
    var pageviews = 0
    var bounced = 0
    var durationSeconds = 0
    var revenueMinor = 0
    var purchases = 0
    var goals = 0
}

struct SiteSeries: Codable {
    let siteId: UUID
    let series: [DailyPoint]
}

struct Totals: Codable, Equatable {
    var visitors = 0
    var sessions = 0
    var bouncedSessions = 0
    var avgDurationSeconds = 0.0
    var pagesPerVisit = 0.0
    var goalCompletions = 0
}

struct BreakdownRow: Codable, Hashable, Identifiable {
    let key: String
    let visitors: Int
    var id: String { key }
}

enum Dimension: String, Codable, CaseIterable, Identifiable {
    case source = "utm_source", page, country, device, goal = "goal_event"
    var id: String { rawValue }

    var title: String {
        switch self {
        case .source: "Sources"
        case .page: "Pages"
        case .country: "Countries"
        case .device: "Devices"
        case .goal: "Goals"
        }
    }

    /// Raw database keys are for machines; this is what people read.
    func label(for key: String) -> String {
        if key == "(unknown)" { return "Unknown" }
        switch self {
        case .source: return key == "direct" ? "Direct" : key
        case .country: return Locale.current.localizedString(forRegionCode: key) ?? key
        case .device: return key.prefix(1).uppercased() + key.dropFirst()
        case .page, .goal: return key
        }
    }
}

struct CountRow: Codable, Hashable, Identifiable {
    let key: String
    let count: Int
    var id: String { key }
}

struct LivePoint: Codable, Hashable {
    let bucket: Date
    let views: Int
}

struct FeedItem: Codable, Hashable {
    let type: String
    let label: String
    let at: Date
    var path: String? = nil
    var siteId: UUID? = nil
    /// An error's whole message; the label is cut short.
    var detail: String? = nil

    /// Page-speed readings and time-on-page pings aren't things people do.
    var isActivity: Bool { type != "vital" && type != "engagement" }
    /// "/" means nothing to most people.
    var text: String {
        switch type {
        case "pageview": label == "/" ? "Viewed the home page" : "Viewed \(label)"
        case "error": "Error: \(label)"
        case "identify": "A visitor signed in"
        default: label
        }
    }
}

struct LiveSnapshot: Codable {
    let activeVisitors: Int
    let views5: Int
    let goals5: Int
    let purchaseCount: Int
    let revenueMinor: Int
    let currency: String?
    let series: [LivePoint]
    let pages: [CountRow]
    let referrers: [CountRow]
    let feed: [FeedItem]
}

struct Goal: Codable, Identifiable, Hashable {
    let id: UUID
    let name: String
    let rules: [Rule]

    struct Rule: Codable, Hashable {
        let matchType: String
        let op: String
        let value: String
        enum CodingKeys: String, CodingKey { case matchType = "match_type", op = "operator", value }
    }
    enum CodingKeys: String, CodingKey { case id, name, rules = "klout_goal_rules" }
}

struct Keyword: Codable, Identifiable, Hashable {
    let id: UUID
    let siteId: UUID
    let keyword: String
    let domain: String
    let country: String
    let language: String
    var alertThreshold: Int
    let lastPosition: Int?
    let previousPosition: Int?
    let bestPosition: Int?
    let lastUrl: String?
    let lastError: String?
    let lastCheckedAt: Date?
    /// Checked every 3 hours until then, daily afterwards.
    var boostUntil: Date?
    /// True once there are two checks to compare. Missing in older caches.
    var compared: Bool? = nil
    /// Google's answers vary, so each check asks several times: how many of
    /// those showed the site on page one. Nil when it was found further down.
    var lastSeenIn: Int? = nil
    var lastSearches: Int? = nil
    /// The last position it had, and when. Kept after it drops out.
    var rankedPosition: Int? = nil
    var rankedAt: Date? = nil

    /// Worth saying only when the answers differed.
    var agreement: String? {
        guard lastPosition != nil, let seen = lastSeenIn, let all = lastSearches, seen > 0, seen < all else { return nil }
        return "Google showed this site in \(seen) of \(all) searches. Its answers vary, so this is the usual position when it appears."
    }

    enum CodingKeys: String, CodingKey {
        case boostUntil = "boost_until"
        case id, keyword, domain, country, language, compared
        case lastSeenIn = "last_seen_in", lastSearches = "last_searches"
        case rankedPosition = "ranked_position", rankedAt = "ranked_at"
        case siteId = "site_id", alertThreshold = "alert_threshold", lastPosition = "last_position"
        case previousPosition = "previous_position", bestPosition = "best_position", lastUrl = "last_url"
        case lastError = "last_error", lastCheckedAt = "last_checked_at"
    }

    func isBoosted(now: Date = Date()) -> Bool { boostUntil.map { $0 > now } ?? false }
}

struct RankCheck: Codable, Identifiable, Hashable {
    let id: Int
    let position: Int?
    let depth: Int
    let checkedAt: Date
    /// How many of the searches showed it on page one. Nil when it was further
    /// down, and for checks that searched only once.
    var seenIn: Int? = nil
    var searches: Int? = nil
    enum CodingKeys: String, CodingKey { case id, position, depth, searches, checkedAt = "checked_at", seenIn = "seen_in" }
}

struct RankAlert: Codable, Identifiable, Hashable {
    let id: Int
    let kind: String
    let fromPosition: Int?
    let toPosition: Int?
    let createdAt: Date
    let keyword: Ref

    struct Ref: Codable, Hashable { let keyword: String; let domain: String }
    enum CodingKeys: String, CodingKey {
        case id, kind, fromPosition = "from_position", toPosition = "to_position"
        case createdAt = "created_at", keyword = "klout_keywords"
    }

    var isGood: Bool { ["up", "entered", "top10_in"].contains(kind) }

    /// One sentence, used by both the notification and the in-app list.
    var message: String {
        let from = fromPosition.map { "#\($0)" } ?? "–"
        let to = toPosition.map { "#\($0)" } ?? "–"
        switch kind {
        case "entered": return "Now ranking at \(to) on Google"
        case "dropped": return "Dropped out of the top \(Config.rankDepth), was \(from)"
        case "top10_in": return "Reached the top 10: \(from) to \(to)"
        case "top10_out": return "Left the top 10: \(from) to \(to)"
        case "up": return "Moved up: \(from) to \(to)"
        default: return "Slipped: \(from) to \(to)"
        }
    }

    /// "2 up, 3 down. xtube to #8, flipagram to #1 and 3 more."
    static func summary(_ alerts: [RankAlert]) -> String {
        let up = alerts.filter(\.isGood).count, down = alerts.count - up
        let counts = [up > 0 ? "\(up) up" : nil, down > 0 ? "\(down) down" : nil].compactMap { $0 }.joined(separator: ", ")
        let named = alerts.prefix(2).map { "\($0.keyword.keyword) to \($0.toPosition.map { "#\($0)" } ?? "\(Config.rankDepth)+")" }.joined(separator: ", ")
        return "\(counts). \(named)" + (alerts.count > 2 ? " and \(alerts.count - 2) more." : ".")
    }
}
