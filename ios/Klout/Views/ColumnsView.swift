import SwiftUI

/// Every graph in the app is slim capsules on a line, with a dot where there was nothing.
enum ColumnDrawing {
    static func box(_ i: Int, of count: Int, in width: CGFloat) -> CGRect {
        let step = width / CGFloat(max(count, 1))
        return CGRect(x: CGFloat(i) * step, y: 0, width: step, height: 0)
    }

    static func bar(_ i: Int, of count: Int, in width: CGFloat) -> (x: CGFloat, width: CGFloat) {
        let b = box(i, of: count, in: width)
        let w = min(max(b.width * 0.62, 1.5), 16)
        return (b.midX - w / 2, w)
    }

    static func column(_ x: CGFloat, _ y: CGFloat, _ width: CGFloat, _ height: CGFloat) -> Path {
        let r = min(width / 2, height / 2, 5)
        return Path(roundedRect: CGRect(x: x, y: y, width: width, height: height), cornerRadius: r, style: .continuous)
    }

    /// Columns up from `line`, or hanging from it.
    static func draw(_ values: [Double], color: Color, line: CGFloat, room: CGFloat, down: Bool = false, in context: GraphicsContext, width: CGFloat) {
        let most = values.max() ?? 0
        for (i, v) in values.enumerated() {
            let b = bar(i, of: values.count, in: width)
            let h = Columns.height(v, of: most, room: room, least: min(b.width, 6))
            if h > 0 {
                context.fill(column(b.x, down ? line : line - h, b.width, h), with: .color(color))
            } else {
                let d = min(b.width, 6)
                context.fill(Path(ellipseIn: CGRect(x: b.x + (b.width - d) / 2, y: down ? line : line - d, width: d, height: d)), with: .color(Theme.empty))
            }
        }
    }

    /// A light band behind the picked column.
    static func band(_ i: Int, of count: Int, in context: GraphicsContext, size: CGSize) {
        let lit = box(i, of: count, in: size.width), w = min(max(lit.width, 6), 34)
        context.fill(Path(roundedRect: CGRect(x: lit.midX - w / 2, y: 0, width: w, height: size.height), cornerRadius: min(w / 2, 6), style: .continuous), with: .color(Theme.raised))
    }

    /// A number over a column, kept inside the graph.
    static func label(_ text: String, at x: CGFloat, y: CGFloat, in context: GraphicsContext, width: CGFloat) {
        let t = context.resolve(Text(text).font(.caption.weight(.medium)).foregroundStyle(Theme.ink))
        let size = t.measure(in: CGSize(width: width, height: 40))
        context.draw(t, at: CGPoint(x: min(max(x, size.width / 2), width - size.width / 2), y: y), anchor: .bottom)
    }
}

/// Columns alone, as large as the space they get.
struct Sparkline: View {
    let values: [Double]
    var color = Theme.people
    var body: some View {
        Canvas { context, size in
            ColumnDrawing.draw(values, color: color, line: size.height, room: size.height, in: context, width: size.width)
        }
    }
}

/// Every day of the period: people above the line, money below it, the picked one lit.
/// The two never share a scale.
struct DayColumns: View {
    let up: [Double]
    /// nil when there's no money to show.
    let down: [Double]?
    let days: [String]
    let markers: [MentionDay]
    let index: Int
    let pick: (Int, Bool) -> Void

    private let upRoom: CGFloat = 112
    private var line: CGFloat { (markers.isEmpty ? 6 : 30) + upRoom }
    private var height: CGFloat { line + (down == nil ? 4 : 44) }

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
        VStack(spacing: 6) {
            Canvas { context, size in
                ColumnDrawing.band(index, of: up.count, in: context, size: size)
                ColumnDrawing.draw(up, color: Theme.people, line: line, room: upRoom, in: context, width: size.width)
                if let down { ColumnDrawing.draw(down, color: Theme.money, line: line + 5, room: 36, down: true, in: context, width: size.width) }
            }
            .frame(height: height)
            .overlay { if !markers.isEmpty { pictures } }
            // The whole graph is the target: tap anywhere, or hold and slide.
            .overlay { PlotTouch { x, sliding in pick(Columns.index(at: x, count: up.count), sliding) } }
            dates
        }
    }

    /// Who posted, on top of that day's column.
    private var pictures: some View {
        GeometryReader { g in
            let most = up.max() ?? 0
            ForEach(markers, id: \.day) { m in
                if let i = days.firstIndex(of: m.day), up.indices.contains(i) {
                    let tall = Columns.height(up[i], of: most, room: upRoom, least: 4)
                    MentionMarker(day: m, on: i == index)
                        .position(x: min(max(ColumnDrawing.box(i, of: up.count, in: g.size.width).midX, 12), g.size.width - 12), y: line - tall - 15)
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
                if let best = grid.best, let date = Period.date(best.day) { Text("Best \(date.formatted(DayColumns.date)): \(Format.count(best.visitors))").oneLine() }
            }
        }
        .panel(padding: 0)
    }
}
