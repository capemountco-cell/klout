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
