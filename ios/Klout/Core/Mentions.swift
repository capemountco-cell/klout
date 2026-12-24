import Foundation

/// A phrase to look for on X.
struct MentionTerm: Codable, Identifiable, Hashable {
    let id: UUID
    let siteId: UUID
    let term: String
    let lastError: String?
    let lastCheckedAt: Date?
    enum CodingKeys: String, CodingKey {
        case id, term, siteId = "site_id", lastError = "last_error", lastCheckedAt = "last_checked_at"
    }
}

/// How many posts one UTC day had, with up to two of their authors' pictures.
struct MentionDay: Codable, Hashable {
    let day: String
    let count: Int
    let avatars: [String]
}

struct Mention: Codable, Identifiable, Hashable {
    let id: String
    let postedAt: Date
    let name: String
    let handle: String
    let avatar: String?
    let body: String
    let likes: Int
    let replies: Int
    let reposts: Int
    let views: Int
    enum CodingKeys: String, CodingKey { case id, name, handle, avatar, body, likes, replies, reposts, views, postedAt = "posted_at" }

    var link: URL { URL(string: "https://x.com/\(handle)/status/\(id)") ?? URL(string: "https://x.com")! }
}

/// Which days get a marker on the chart, and what a tap means.
enum ChartDays {
    /// Days a 40-point marker covers when `days` share a phone's width.
    static func gap(days: Int) -> Int { max(1, Int((40.0 * Double(days) / 300).rounded(.up))) }

    /// The busiest days first, dropping any that would overlap one already kept.
    static func markers(_ mentions: [MentionDay], in days: [String]) -> [MentionDay] {
        let index = Dictionary(uniqueKeysWithValues: days.enumerated().map { ($1, $0) })
        let gap = gap(days: days.count)
        var kept: [(Int, MentionDay)] = []
        for m in mentions.sorted(by: { ($1.count, $0.day) < ($0.count, $1.day) }) {
            guard let i = index[m.day], m.count > 0, kept.allSatisfy({ abs($0.0 - i) >= gap }) else { continue }
            kept.append((i, m))
        }
        return kept.sorted { $0.0 < $1.0 }.map(\.1)
    }

    /// The day a tap at `index` picks: a marker under the finger wins over the
    /// exact day, which can be only a few points wide.
    static func snap(_ index: Int, to markers: [MentionDay], in days: [String]) -> Int {
        let reach = gap(days: days.count) / 2
        let near = markers.compactMap { days.firstIndex(of: $0.day) }.filter { abs($0 - index) <= reach }
        return near.min { abs($0 - index) < abs($1 - index) } ?? index
    }

    /// Evenly spread days to label, always including the first and last.
    static func labels(_ days: [String], count: Int = 4) -> [String] {
        guard days.count > count else { return days }
        return (0..<count).map { days[$0 * (days.count - 1) / (count - 1)] }
    }
}
