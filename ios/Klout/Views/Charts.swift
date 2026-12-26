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

/// A month at a time, with how many people came written on each day.
struct VisitorsByDay: View {
    let days: [InsightDay]
    /// Months back from this one.
    @State private var back = 0

    var body: some View {
        let first = Calendar.current.firstWeekday
        let months = VisitorCalendar(days: days.map { ($0.day, $0.visitors) }, today: Date(), firstWeekday: first).months
        let index = max(months.count - 1 - back, 0), month = months[index]
        VStack(spacing: 0) {
            CardHeader(title: "Visitors by day") {
                HStack(spacing: 0) {
                    step("chevron.left", "Previous month", enabled: index > 0) { back = months.count - index }
                    Text(month.first.formatted(Self.month)).font(.subheadline.weight(.medium)).foregroundStyle(Theme.ink).oneLine()
                        .frame(minWidth: 80).accessibilityIdentifier("calendarMonth")
                    step("chevron.right", "Next month", enabled: index < months.count - 1) { back = months.count - 2 - index }
                }
                .padding(.trailing, -12)
            }
            VStack(spacing: 3) {
                HStack(spacing: 3) {
                    ForEach(0..<7, id: \.self) { i in
                        Text(Self.weekdays[(first - 1 + i) % 7]).font(.caption).foregroundStyle(Theme.secondary).oneLine()
                            .frame(maxWidth: .infinity).frame(height: 20)
                    }
                }
                .accessibilityHidden(true)
                ForEach(0..<(month.lead + month.days.count + 6) / 7, id: \.self) { week in
                    HStack(spacing: 3) {
                        ForEach(0..<7, id: \.self) { i in
                            let n = week * 7 + i - month.lead
                            if month.days.indices.contains(n) {
                                cell(month.days[n], best: month.days[n] == month.best)
                            } else {
                                Color.clear.frame(height: 42).accessibilityHidden(true)
                            }
                        }
                    }
                }
            }
            .padding(.horizontal, 10).padding(.top, 8).padding(.bottom, 12)
            CardFooter {
                if let best = month.best {
                    RoundedRectangle(cornerRadius: 3).fill(Theme.people).frame(width: 10, height: 10).accessibilityHidden(true)
                    Text("Busiest: \(best.date.formatted(Self.full)), \(people(best.visitors))").oneLine()
                } else {
                    Text("No visitors this month")
                }
            }
        }
        .dynamicTypeSize(...DynamicTypeSize.xLarge)
        .panel(padding: 0)
    }

    private func step(_ icon: String, _ name: String, enabled: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: icon).font(.footnote.weight(.semibold)).foregroundStyle(enabled ? Theme.ink : Theme.muted)
                .frame(width: Theme.tap, height: Theme.tap).contentShape(Rectangle())
        }
        .buttonStyle(.plain).disabled(!enabled).accessibilityLabel(name)
    }

    private func cell(_ day: VisitorCalendar.Day, best: Bool) -> some View {
        let shape = RoundedRectangle(cornerRadius: 8, style: .continuous), came = day.visitors > 0
        return VStack(spacing: 0) {
            Text("\(Period.utc.component(.day, from: day.date))")
                .font(came ? .caption2 : .footnote)
                .foregroundStyle(best ? Theme.background : came ? Theme.secondary : day.isAhead ? Theme.muted : Theme.placeholder)
            if came {
                Text(day.visitors < 1000 ? "\(day.visitors)" : day.visitors.formatted(.number.notation(.compactName).precision(.fractionLength(0...1))))
                    .font(.footnote.weight(.semibold)).foregroundStyle(best ? Theme.background : Theme.ink)
            }
        }
        .monospacedDigit().oneLine().padding(.horizontal, 2)
        .frame(maxWidth: .infinity).frame(height: 42)
        .background(best ? Theme.people : came ? Color(rgb: 0x1D2A45) : .clear, in: shape)
        .overlay { if day.isToday { shape.strokeBorder(best ? Theme.ink : Theme.placeholder, lineWidth: 1) } }
        .accessibilityElement()
        .accessibilityLabel("\(day.isToday ? "Today, " : "")\(day.date.formatted(Self.full)), \(people(day.visitors))")
        .accessibilityIdentifier("calendarDay")
        .accessibilityHidden(day.isAhead)
    }

    private func people(_ n: Int) -> String { n == 1 ? "1 visitor" : "\(Format.count(n)) visitors" }
    private static let weekdays: [String] = {
        var c = Period.utc
        c.locale = .current
        return c.shortStandaloneWeekdaySymbols
    }()
    private static let month = style(.dateTime.month(.wide))
    private static let full = style(.dateTime.weekday(.wide).month(.abbreviated).day())
    private static func style(_ s: Date.FormatStyle) -> Date.FormatStyle {
        var s = s
        s.timeZone = Period.utc.timeZone
        return s
    }
}
