import SwiftUI

/// Draws a series the way every graph in the app does: a round line over a
/// fill that fades out, with today, which isn't over, dotted.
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
        guard p.count > 1, let first = p.first, let last = p.last else { return }
        var area = path(p, floor: floor)
        area.addLine(to: CGPoint(x: last.x, y: floor))
        area.addLine(to: CGPoint(x: first.x, y: floor))
        area.closeSubpath()
        let fade = Gradient(stops: [.init(color: color.opacity(0.42), location: 0), .init(color: color.opacity(0.12), location: 0.55), .init(color: color.opacity(0), location: 1)])
        context.fill(area, with: .linearGradient(fade, startPoint: CGPoint(x: 0, y: p.map(\.y).min() ?? 0), endPoint: CGPoint(x: 0, y: floor)))
        context.stroke(path(p, floor: floor, segments: 0..<(p.count - 2)), with: .color(color), style: StrokeStyle(lineWidth: width, lineCap: .round, lineJoin: .round))
        context.stroke(path(p, floor: floor, segments: (p.count - 2)..<(p.count - 1)), with: .color(color), style: dots(width))
    }

    static func dots(_ width: CGFloat) -> StrokeStyle { StrokeStyle(lineWidth: width, lineCap: .round, dash: [0.1, width * 2]) }

    static func circle(_ p: CGPoint, _ radius: CGFloat) -> Path {
        Path(ellipseIn: CGRect(x: p.x - radius, y: p.y - radius, width: radius * 2, height: radius * 2))
    }
}
