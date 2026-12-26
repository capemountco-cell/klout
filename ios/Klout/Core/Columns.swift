import Foundation

/// The arithmetic behind every graph in the app: one column per day, check or minute.
enum Columns {
    /// How tall a value is, out of `room`. Anything above zero stays visible.
    static func height(_ value: Double, of most: Double, room: Double, least: Double) -> Double {
        value > 0 && most > 0 ? max(value / most * room, least) : 0
    }

    /// The column under a finger, `x` being 0 at the left edge and 1 at the right.
    static func index(at x: Double, count: Int) -> Int { max(0, min(Int((x * Double(count)).rounded(.down)), count - 1)) }

    /// 1 for the first place in Google, 0 for the hundredth. Going from 10 to 5
    /// matters more than going from 90 to 85, so it takes up more room.
    static func rank(_ position: Int) -> Double { max(0, 1 - log(Double(max(position, 1))) / log(100)) }

    /// Page views for each of the last `count` minutes, the current one last.
    static func minutes(_ points: [LivePoint], now: Date, count: Int = 30) -> [Int] {
        let last = Int(now.timeIntervalSince1970 / 60)
        var views = Array(repeating: 0, count: count)
        for p in points {
            let i = count - 1 - (last - Int(p.bucket.timeIntervalSince1970 / 60))
            if views.indices.contains(i) { views[i] += p.views }
        }
        return views
    }
}

extension Columns {
    /// Adds neighbours together until there are at most `count` columns, the newest always whole.
    static func fold(_ values: [Double], into count: Int) -> [Double] {
        guard values.count > count, count > 0 else { return values }
        let size = Int((Double(values.count) / Double(count)).rounded(.up))
        return stride(from: values.count, to: 0, by: -size).reversed().map { end in
            values[max(end - size, 0)..<end].reduce(0, +)
        }
        .suffix(count).map { $0 }
    }
}

/// The last 13 weeks, Monday first, each day from 0 (nobody) to 4 (among the busiest quarter).
struct DayGrid {
    static let weeks = 13
    /// A column per week. Days that haven't come yet are nil.
    let levels: [[Int?]]
    let active: Int
    let best: (day: String, visitors: Int)?

    init(days: [(day: String, visitors: Int)], today: Date) {
        let end = Period.utc.startOfDay(for: today)
        let weekday = (Period.utc.component(.weekday, from: end) + 5) % 7
        let first = Period.utc.date(byAdding: .day, value: -(Self.weeks - 1) * 7 - weekday, to: end)!
        let visitors = Dictionary(days.map { ($0.day, $0.visitors) }) { $1 }
        let all: [(day: String, visitors: Int)] = (0..<(Self.weeks - 1) * 7 + weekday + 1).map {
            let day = Period.day(Period.utc.date(byAdding: .day, value: $0, to: first)!)
            return (day, visitors[day] ?? 0)
        }
        let busy = all.map(\.visitors).filter { $0 > 0 }.sorted()
        levels = (0..<Self.weeks).map { week in
            (0..<7).map { day in
                let i = week * 7 + day
                guard all.indices.contains(i) else { return nil }
                let v = all[i].visitors
                guard v > 0 else { return 0 }
                let upTo = busy.lastIndex { $0 <= v }! + 1
                return Int((Double(upTo) / Double(busy.count) * 4).rounded(.up))
            }
        }
        active = busy.count
        best = all.filter { $0.visitors > 0 }.max { ($0.visitors, $0.day) < ($1.visitors, $1.day) }
    }
}
