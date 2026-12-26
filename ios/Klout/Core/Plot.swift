import Foundation

/// The arithmetic behind every graph in the app: one point per day, check or minute.
enum Plot {
    /// The point under a finger, `x` being 0 at the left edge and 1 at the right.
    static func index(at x: Double, count: Int) -> Int { max(0, min(Int((x * Double(count)).rounded(.down)), count - 1)) }

    /// How steep a curve through the points is at each of them. Between two points it
    /// never goes past either, so it can't dip under zero or rise over a peak.
    static func slopes(_ p: [CGPoint]) -> [CGFloat] {
        guard p.count > 1 else { return p.map { _ in 0 } }
        let steps = (1..<p.count).map { (p[$0].y - p[$0 - 1].y) / (p[$0].x - p[$0 - 1].x) }
        let inner = (1..<steps.count).map { i -> CGFloat in
            let a = steps[i - 1], b = steps[i]
            return a * b <= 0 ? 0 : 2 * a * b / (a + b)
        }
        return [steps[0]] + inner + [steps[steps.count - 1]]
    }

    /// The round number halfway up an axis that has to reach `most`.
    static func half(of most: Double, whole: Bool) -> Double {
        guard most > 0 else { return 1 }
        var unit = pow(10, (log10(most / 2)).rounded(.down) - 1)
        if whole { unit = max(unit, 1) }
        while true {
            for k in [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8] {
                let step = k * unit
                if step * 2 >= most * 0.999_999, !whole || step == step.rounded() { return step }
            }
            unit *= 10
        }
    }

    /// Where the coloured line starts: the last empty point before the first real one.
    /// nil when there's nothing to draw.
    static func start(_ values: [Double]) -> Int? { values.firstIndex { $0 > 0 }.map { max($0 - 1, 0) } }

    /// Places in Google to mark beside the graph, best first. They reach around every position in it.
    static func ranks(_ positions: [Int]) -> [Int] {
        let all = [1, 3, 5, 10, 20, 30, 50, 100]
        guard let best = positions.min(), let worst = positions.max() else { return [1, 10, 100] }
        var from = all.lastIndex { $0 <= best } ?? 0, to = all.firstIndex { $0 >= worst } ?? all.count - 1
        if from == to { from = max(from - 1, 0); to = min(to + 1, all.count - 1) }
        let shown = Array(all[from...to])
        guard shown.count > 4 else { return shown }
        // The ends, and every other one between.
        return shown.enumerated().filter { $0.offset == 0 || $0.offset == shown.count - 1 || ($0.offset % 2 == 0 && $0.offset < shown.count - 2) }.map(\.element)
    }

    /// 0 at the best marked place, 1 at the worst. Going from 10 to 5 matters more than
    /// going from 90 to 85, so it takes up more room.
    static func depth(_ position: Int, in ranks: [Int]) -> Double {
        let best = log(Double(ranks[0])), worst = log(Double(ranks[ranks.count - 1]))
        return min(max((log(Double(max(position, 1))) - best) / (worst - best), 0), 1)
    }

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

extension Plot {
    /// Adds neighbours together until there are at most `count` points, the newest always whole.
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
