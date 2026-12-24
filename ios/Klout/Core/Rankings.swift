import Foundation

/// What happened to a keyword between its last two checks.
enum Movement: Equatable {
    case unchecked, first, entered, left, same, outside
    case up(Int), down(Int)
}

extension Keyword {
    var movement: Movement {
        if lastCheckedAt == nil { return .unchecked }
        guard compared == true || previousPosition != nil else { return .first }
        switch (previousPosition, lastPosition) {
        case (nil, nil): return .outside
        case (nil, _): return .entered
        case (_, nil): return .left
        case let (before?, now?): return before == now ? .same : before > now ? .up(before - now) : .down(now - before)
        }
    }
}

/// One website's keywords, best position first.
struct KeywordGroup: Identifiable, Equatable {
    let domain: String
    let keywords: [Keyword]
    var id: String { domain }

    var ranked: Int { keywords.filter { $0.lastPosition != nil }.count }
    var rising: Int { keywords.filter { if case .up = $0.movement { true } else { $0.movement == .entered } }.count }
    var falling: Int { keywords.filter { if case .down = $0.movement { true } else { $0.movement == .left } }.count }

    /// Websites stay in alphabetical order, so they don't jump around as positions change.
    static func make(_ keywords: [Keyword]) -> [KeywordGroup] {
        func site(_ domain: String) -> String {
            let d = domain.lowercased()
            return d.hasPrefix("www.") ? String(d.dropFirst(4)) : d
        }
        return Dictionary(grouping: keywords) { site($0.domain) }
            .map { domain, all in
                KeywordGroup(domain: domain, keywords: all.sorted { a, b in
                    let x = a.lastPosition ?? Int.max, y = b.lastPosition ?? Int.max
                    if x != y { return x < y }
                    let order = a.keyword.localizedStandardCompare(b.keyword)
                    return order == .orderedSame ? a.id.uuidString < b.id.uuidString : order == .orderedAscending
                })
            }
            .sorted { $0.domain < $1.domain }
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
