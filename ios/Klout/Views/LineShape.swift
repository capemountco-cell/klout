import SwiftUI

/// Draws a series the way every graph in the app does: a round line, with
/// today, which isn't over, dotted.
enum LineShape {
    static func path(_ p: [CGPoint], floor: CGFloat, segments range: Range<Int>? = nil) -> Path {
        let segments = Curve.segments(p, floor: floor), range = range ?? 0..<segments.count
        var path = Path()
        guard !range.isEmpty, range.upperBound <= segments.count else { return path }
        path.move(to: p[range.lowerBound])
        for s in segments[range] { path.addCurve(to: s.to, control1: s.control1, control2: s.control2) }
        return path
    }

    static func draw(_ p: [CGPoint], floor: CGFloat, color: Color, width: CGFloat, in context: GraphicsContext) {
        guard p.count > 1 else { return }
        context.stroke(path(p, floor: floor, segments: 0..<(p.count - 2)), with: .color(color), style: StrokeStyle(lineWidth: width, lineCap: .round, lineJoin: .round))
        context.stroke(path(p, floor: floor, segments: (p.count - 2)..<(p.count - 1)), with: .color(color), style: dots(width))
    }

    static func dots(_ width: CGFloat) -> StrokeStyle { StrokeStyle(lineWidth: width, lineCap: .round, dash: [0.1, width * 2]) }

    static func circle(_ p: CGPoint, _ radius: CGFloat) -> Path {
        Path(ellipseIn: CGRect(x: p.x - radius, y: p.y - radius, width: radius * 2, height: radius * 2))
    }
}
