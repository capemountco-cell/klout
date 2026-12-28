import Foundation

/// What happened to a keyword between its last two checks.
enum Movement: Equatable {
    case unchecked, first, entered, left, same, outside
    case up(Int), down(Int)

    /// From one check to the next. nil is not found.
    init(from before: Int?, to now: Int?) {
        switch (before, now) {
        case (nil, nil): self = .outside
        case (nil, _): self = .entered
        case (_, nil): self = .left
        case let (before?, now?): self = before == now ? .same : before > now ? .up(before - now) : .down(now - before)
        }
    }
}

extension Keyword {
    var movement: Movement {
        if lastCheckedAt == nil { return .unchecked }
        guard compared == true || previousPosition != nil else { return .first }
        return Movement(from: previousPosition, to: lastPosition)
    }
}

/// What comes first in Rankings.
extension Keyword {
    /// The server turns down a second check within 15 minutes.
    func checkedRecently(now: Date = Date()) -> Bool { lastCheckedAt.map { now.timeIntervalSince($0) < 15 * 60 } ?? false }
    /// Those worth checking now, the longest ago first.
    static func checkable(_ all: [Keyword], now: Date = Date()) -> [Keyword] {
        all.filter { !$0.checkedRecently(now: now) }.sorted { ($0.lastCheckedAt ?? .distantPast) < ($1.lastCheckedAt ?? .distantPast) }
    }
}

enum RankOrder: String, CaseIterable {
    case rank, climb

    var label: String { self == .rank ? "Highest rank" : "Biggest climb" }

    /// The other measure settles a tie, then the name, so equal rows never swap places.
    func sorted(_ keywords: [Keyword]) -> [Keyword] {
        keywords.sorted { a, b in
            if let first = precedes(a, b) { return first }
            let order = a.keyword.localizedStandardCompare(b.keyword)
            return order == .orderedSame ? a.id.uuidString < b.id.uuidString : order == .orderedAscending
        }
    }

    /// Nil when neither measure tells the two apart.
    func precedes(_ a: Keyword, _ b: Keyword) -> Bool? {
        let place = (a.lastPosition ?? .max, b.lastPosition ?? .max), climb = (a.climb, b.climb)
        let byPlace = place.0 == place.1 ? nil : place.0 < place.1
        let byClimb = climb.0 == climb.1 ? nil : climb.0 > climb.1
        return self == .rank ? byPlace ?? byClimb : byClimb ?? byPlace
    }
}

extension Keyword {
    /// Places gained at the last check, negative when it fell. Outside the results counts as one place below them.
    var climb: Int {
        let outside = Config.rankDepth + 1
        return switch movement {
        case .up(let n): n
        case .down(let n): -n
        case .entered: outside - (lastPosition ?? outside)
        case .left: (previousPosition ?? outside) - outside
        case .unchecked, .first, .same, .outside: 0
        }
    }
}

/// One website's keywords, in the chosen order.
struct KeywordGroup: Identifiable, Equatable {
    let domain: String
    let keywords: [Keyword]
    var id: String { domain }

    var ranked: Int { keywords.filter { $0.lastPosition != nil }.count }
    var rising: Int { keywords.filter { if case .up = $0.movement { true } else { $0.movement == .entered } }.count }
    var falling: Int { keywords.filter { if case .down = $0.movement { true } else { $0.movement == .left } }.count }

    /// A website stands where its first keyword would.
    static func make(_ keywords: [Keyword], by order: RankOrder = .rank) -> [KeywordGroup] {
        func site(_ domain: String) -> String {
            let d = domain.lowercased()
            return d.hasPrefix("www.") ? String(d.dropFirst(4)) : d
        }
        return Dictionary(grouping: keywords) { site($0.domain) }
            .map { domain, all in
                KeywordGroup(domain: domain, keywords: order.sorted(all))
            }
            .sorted { a, b in order.precedes(a.keywords[0], b.keywords[0]) ?? (a.domain < b.domain) }
    }
}

/// One day of a keyword's checks, newest first.
struct RankDay: Identifiable, Equatable {
    let day: Date
    let checks: [RankCheck]
    var id: Date { day }

    /// Days and hours are the phone's own, not UTC: "when did I rank" is about your day.
    static func make(_ checks: [RankCheck], calendar: Calendar = .current) -> [RankDay] {
        Dictionary(grouping: checks) { calendar.startOfDay(for: $0.checkedAt) }
            .map { RankDay(day: $0, checks: $1.sorted { $0.checkedAt > $1.checkedAt }) }
            .sorted { $0.day > $1.day }
    }

    /// The newest `count` checks, keeping their days.
    static func newest(_ count: Int, of checks: [RankCheck], calendar: Calendar = .current) -> [RankDay] {
        make(Array(checks.sorted { $0.checkedAt > $1.checkedAt }.prefix(count)), calendar: calendar)
    }
}
