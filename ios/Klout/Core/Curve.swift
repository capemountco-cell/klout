import Foundation

/// A smooth line through every point. Each day's slope comes from its
/// neighbours, so days that are nearly equal don't turn into flat steps.
enum Curve {
    struct Segment: Equatable {
        let to: CGPoint
        let control1: CGPoint
        let control2: CGPoint
    }

    /// `floor` is the y of zero: the line never dips under it between two days.
    static func segments(_ p: [CGPoint], floor: CGFloat) -> [Segment] {
        guard p.count > 1 else { return [] }
        let slopes = p.indices.map { i -> CGFloat in
            let a = p[max(i - 1, 0)], b = p[min(i + 1, p.count - 1)]
            return b.x == a.x ? 0 : (b.y - a.y) / (b.x - a.x)
        }
        return p.indices.dropLast().map { i in
            let a = p[i], b = p[i + 1], third = (b.x - a.x) / 3
            return Segment(to: b, control1: CGPoint(x: a.x + third, y: min(a.y + slopes[i] * third, floor)),
                           control2: CGPoint(x: b.x - third, y: min(b.y - slopes[i + 1] * third, floor)))
        }
    }
}
