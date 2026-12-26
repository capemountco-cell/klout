import SwiftUI

/// Every graph in the app is a thin line over a flat tint, grey until there's something to show.
enum LineDrawing {
    /// Smooth, through every point.
    static func curve(_ p: [CGPoint]) -> Path {
        Path { path in
            guard let first = p.first else { return }
            path.move(to: first)
            let m = Plot.slopes(p)
            for i in p.indices.dropFirst() {
                let a = p[i - 1], b = p[i], third = (b.x - a.x) / 3
                path.addCurve(to: b, control1: CGPoint(x: a.x + third, y: a.y + m[i - 1] * third), control2: CGPoint(x: b.x - third, y: b.y - m[i] * third))
            }
        }
    }

    static func style(_ width: CGFloat, dash: [CGFloat] = []) -> StrokeStyle { StrokeStyle(lineWidth: width, lineCap: .round, lineJoin: .round, dash: dash) }

    static func draw(_ values: [Double], at points: [CGPoint], base: CGFloat, color: Color, width: CGFloat = 2, in context: GraphicsContext) {
        guard let first = points.first, let last = points.last else { return }
        let start = Plot.start(values) ?? points.count - 1
        if start > 0 { rule(from: first.x, to: points[start].x, y: base, color: Theme.muted, width: width, in: context) }
        guard Plot.start(values) != nil else { return }
        let line = curve(Array(points[start...]))
        var area = line
        area.addLine(to: CGPoint(x: last.x, y: base))
        area.addLine(to: CGPoint(x: points[start].x, y: base))
        area.closeSubpath()
        context.fill(area, with: .color(color.opacity(0.13)))
        context.stroke(line, with: .color(color), style: style(width))
    }

    /// A dot with a rim, so it stands off the line.
    static func dot(_ p: CGPoint, radius: CGFloat, color: Color, in context: GraphicsContext) {
        let circle = { (r: CGFloat) in Path(ellipseIn: CGRect(x: p.x - r, y: p.y - r, width: r * 2, height: r * 2)) }
        context.fill(circle(radius + 1), with: .color(Theme.cardTop))
        context.fill(circle(radius), with: .color(color))
    }

    static func rule(from x: CGFloat = 0, to end: CGFloat, y: CGFloat, color: Color = Theme.line, width: CGFloat = 1, in context: GraphicsContext) {
        context.stroke(Path { $0.move(to: CGPoint(x: x, y: y)); $0.addLine(to: CGPoint(x: end, y: y)) }, with: .color(color), style: style(width))
    }

    /// Marks the picked day, down the whole graph.
    static func cursor(_ x: CGFloat, height: CGFloat, in context: GraphicsContext) {
        context.stroke(Path { $0.move(to: CGPoint(x: x, y: 0)); $0.addLine(to: CGPoint(x: x, y: height)) }, with: .color(Theme.muted), lineWidth: 1)
    }

    /// A number at the right edge, level with its line.
    static func mark(_ text: String, y: CGFloat, in context: GraphicsContext, width: CGFloat) {
        context.draw(Text(text).font(.system(size: 12)).monospacedDigit().foregroundStyle(Theme.secondary), at: CGPoint(x: width, y: y), anchor: .trailing)
    }

    /// The middle of a point's share of the width.
    static func x(_ i: Int, of count: Int, in width: CGFloat) -> CGFloat { (CGFloat(i) + 0.5) * width / CGFloat(max(count, 1)) }
}

/// A line alone, as large as the space it gets, with a dot on the newest point.
struct Sparkline: View {
    let values: [Double]
    var color = Theme.people
    var body: some View {
        Canvas { context, size in
            guard values.count > 1 else { return }
            // Room for the dot at the end.
            let edge: CGFloat = 5, most = max(values.max() ?? 0, 0.000_001), base = size.height - edge
            let points = values.enumerated().map { i, v in
                CGPoint(x: edge + CGFloat(i) / CGFloat(values.count - 1) * (size.width - edge * 2), y: base - CGFloat(v / most) * (size.height - edge * 2))
            }
            LineDrawing.draw(values, at: points, base: base, color: color, width: size.width > 100 ? 2 : 1.75, in: context)
            if Plot.start(values) != nil { LineDrawing.dot(points[points.count - 1], radius: 3, color: color, in: context) }
        }
    }
}

/// One line of a day graph, with what its axis says.
struct DaySeries {
    let values: [Double]
    let color: Color
    /// Counts have no halves.
    let whole: Bool
    let label: (Double) -> String
}

/// Every day of the period: people on top, money in its own strip below, one picked day through both.
/// The two never share a scale.
struct DayLines: View {
    let people: DaySeries
    /// nil when there's no money to show.
    let money: DaySeries?
    let days: [String]
    let markers: [MentionDay]
    let index: Int
    let pick: (Int, Bool) -> Void

    /// The numbers at the right edge.
    private let gutter: CGFloat = 46
    private let room: CGFloat = 116
    private let strip: CGFloat = 38
    private var top: CGFloat { markers.isEmpty ? 10 : 30 }
    private var base: CGFloat { top + room }
    private var bottom: CGFloat { money == nil ? base : base + 16 + strip }

    static let date: Date.FormatStyle = {
        var s = Date.FormatStyle.dateTime.day().month(.abbreviated)
        s.timeZone = Period.utc.timeZone
        return s
    }()
    private static let weekday: Date.FormatStyle = {
        var s = Date.FormatStyle.dateTime.weekday(.abbreviated)
        s.timeZone = Period.utc.timeZone
        return s
    }()

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Canvas { context, size in
                let width = size.width - gutter
                let half = Plot.half(of: people.values.max() ?? 0, whole: people.whole)
                for k in 0...2 {
                    let y = base - CGFloat(k) * room / 2
                    LineDrawing.rule(to: width, y: y, in: context)
                    LineDrawing.mark(k == 0 ? "0" : people.label(Double(k) * half), y: y, in: context, width: size.width)
                }
                let above = points(people, half: half, base: base, room: room, width: width)
                var below: [CGPoint] = []
                if let money {
                    let half = Plot.half(of: money.values.max() ?? 0, whole: money.whole)
                    LineDrawing.rule(to: width, y: bottom, in: context)
                    LineDrawing.mark(money.label(half * 2), y: bottom - strip + 4, in: context, width: size.width)
                    below = points(money, half: half, base: bottom, room: strip, width: width)
                }
                LineDrawing.cursor(LineDrawing.x(index, of: days.count, in: width), height: bottom, in: context)
                LineDrawing.draw(people.values, at: above, base: base, color: people.color, in: context)
                if let money {
                    LineDrawing.draw(money.values, at: below, base: bottom, color: money.color, width: 1.75, in: context)
                    LineDrawing.dot(below[index], radius: 3.5, color: money.color, in: context)
                }
                LineDrawing.dot(above[index], radius: 4, color: people.color, in: context)
            }
            // The lowest dots reach under the last rule.
            .frame(height: bottom + 6)
            .overlay { if !markers.isEmpty { pictures.padding(.trailing, gutter) } }
            // The whole graph is the target: tap anywhere, or hold and slide.
            .overlay { PlotTouch { x, sliding in pick(Plot.index(at: x, count: days.count), sliding) }.padding(.trailing, gutter) }
            dates.padding(.trailing, gutter)
        }
    }

    private func points(_ s: DaySeries, half: Double, base: CGFloat, room: CGFloat, width: CGFloat) -> [CGPoint] {
        s.values.enumerated().map { i, v in CGPoint(x: LineDrawing.x(i, of: s.values.count, in: width), y: base - CGFloat(v / (half * 2)) * room) }
    }

    /// Who posted, just above the line on that day.
    private var pictures: some View {
        GeometryReader { g in
            let half = Plot.half(of: people.values.max() ?? 0, whole: people.whole)
            let line = points(people, half: half, base: base, room: room, width: g.size.width)
            ForEach(markers, id: \.day) { m in
                if let i = days.firstIndex(of: m.day), line.indices.contains(i) {
                    MentionMarker(day: m, on: i == index)
                        .position(x: min(max(line[i].x, 12), g.size.width - 12), y: line[i].y - 17)
                }
            }
        }
        .allowsHitTesting(false)
    }

    private var dates: some View {
        HStack(spacing: 0) {
            if days.count <= 7 {
                ForEach(Array(days.enumerated()), id: \.offset) { i, d in
                    Text(i == days.count - 1 ? "Today" : Period.date(d)?.formatted(Self.weekday) ?? "").foregroundStyle(i == index ? Theme.ink : Theme.secondary)
                        .oneLine().frame(maxWidth: .infinity)
                }
            } else {
                Text(Period.date(days[0])?.formatted(Self.date) ?? "")
                Spacer(minLength: 4)
                Text(Period.date(days[(days.count - 1) / 2])?.formatted(Self.date) ?? "")
                Spacer(minLength: 4)
                Text("Today")
            }
        }
        .font(.caption).foregroundStyle(Theme.secondary)
    }
}

/// Who posted that day.
private struct MentionMarker: View {
    let day: MentionDay
    let on: Bool
    var body: some View {
        HStack(spacing: -9) {
            if day.avatars.isEmpty {
                Text(day.count > 99 ? "99+" : "\(day.count)").font(.system(size: 11, weight: .bold)).monospacedDigit().foregroundStyle(Color(rgb: 0x111214))
                    .minimumScaleFactor(0.7).padding(2).frame(width: 20, height: 20).background(Theme.solid, in: Circle())
            } else {
                ForEach(day.avatars.prefix(2), id: \.self) { Avatar(url: $0, letter: "", size: 22) }
            }
        }
        .scaleEffect(on ? 1.15 : 1)
        .animation(.snappy, value: on)
    }
}

/// Each day of the last 13 weeks as a square. Brighter is busier.
struct ActiveDays: View {
    let days: [InsightDay]
    private static let shades = [Theme.raised, Color(rgb: 0x1D2F52), Color(rgb: 0x28477F), Color(rgb: 0x3B69B8), Color(rgb: 0x6C9DF7)]

    var body: some View {
        let grid = DayGrid(days: days.map { ($0.day, $0.visitors) }, today: Date())
        VStack(spacing: 0) {
            CardHeader(title: "Active days", count: grid.active) { Text("\(DayGrid.weeks) weeks").quiet() }
            Canvas { context, size in
                let left: CGFloat = 38, step = (size.width - left) / CGFloat(DayGrid.weeks), tall = size.height / 7
                let side = min(step, tall) - 4
                for (week, column) in grid.levels.enumerated() {
                    for (day, level) in column.enumerated() {
                        guard let level else { continue }
                        let square = CGRect(x: left + CGFloat(week) * step + step - side, y: CGFloat(day) * tall + (tall - side) / 2, width: side, height: side)
                        context.fill(Path(roundedRect: square, cornerRadius: 4, style: .continuous), with: .color(Self.shades[level]))
                    }
                }
                for (day, name) in [(0, "Mon"), (2, "Wed"), (4, "Fri"), (6, "Sun")] {
                    context.draw(Text(name).font(.system(size: 12)).foregroundStyle(Theme.secondary), at: CGPoint(x: 0, y: (CGFloat(day) + 0.5) * tall), anchor: .leading)
                }
            }
            .frame(height: 144).padding(14)
            .accessibilityElement()
            .accessibilityLabel("Visitors came on \(grid.active) of the last \(DayGrid.weeks * 7) days")
            CardFooter {
                Text("Less")
                HStack(spacing: 4) { ForEach(0..<5, id: \.self) { RoundedRectangle(cornerRadius: 3).fill(Self.shades[$0]).frame(width: 11, height: 11) } }.accessibilityHidden(true)
                Text("More")
                Spacer(minLength: 8)
                if let best = grid.best, let date = Period.date(best.day) { Text("Best \(date.formatted(DayLines.date)): \(Format.count(best.visitors))").oneLine() }
            }
        }
        .panel(padding: 0)
    }
}
