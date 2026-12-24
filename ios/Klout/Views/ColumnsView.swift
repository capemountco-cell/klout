import SwiftUI

/// People rise above the line, money hangs below it. The two never share a
/// scale: each half names its own highest day instead.
enum ColumnDrawing {
    static let faint = Color(rgb: 0x48484A)
    /// The period before, showing wherever it was ahead.
    static let ghost = Color(rgb: 0x3F3F43)

    static func box(_ i: Int, of count: Int, in width: CGFloat) -> CGRect {
        let step = width / CGFloat(max(count, 1))
        return CGRect(x: CGFloat(i) * step, y: 0, width: step, height: 0)
    }

    static func bar(_ i: Int, of count: Int, in width: CGFloat) -> (x: CGFloat, width: CGFloat) {
        let b = box(i, of: count, in: width)
        let w = min(b.width - min(max(b.width * 0.28, 1), 8), 36)
        return (b.midX - w / 2, w)
    }

    static func column(_ x: CGFloat, _ y: CGFloat, _ width: CGFloat, _ height: CGFloat) -> Path {
        let r = min(width / 2, height / 2, 9)
        return Path(roundedRect: CGRect(x: x, y: y, width: width, height: height), cornerRadius: r, style: .continuous)
    }

    /// `line` is the y both halves start from.
    static func mirrored(up: [Double], before: [Double] = [], down: [Double]?, line: CGFloat, upRoom: CGFloat, downRoom: CGFloat,
                         openLast: Bool, in context: GraphicsContext, width: CGFloat) {
        let most = max(up.max() ?? 0, before.max() ?? 0), deepest = down?.max() ?? 0
        for i in up.indices {
            let b = bar(i, of: up.count, in: width)
            if before.indices.contains(i) {
                let h = Columns.height(before[i], of: most, room: upRoom, least: 3)
                context.fill(column(b.x, line - h, b.width, h), with: .color(ghost))
            }
            let h = Columns.height(up[i], of: most, room: upRoom, least: 4)
            if h == 0 {
                if !before.indices.contains(i) || before[i] == 0 { context.fill(column(b.x, line - 2, b.width, 2), with: .color(faint)) }
            } else if openLast, i == up.count - 1, b.width > 5 {
                // Today isn't over: an outline that's still filling up.
                let path = column(b.x + 1, line - h + 1, b.width - 2, max(h - 2, 2))
                context.fill(path, with: .color(Color(rgb: 0x1B3350)))
                context.stroke(path, with: .color(Theme.people), lineWidth: 2)
            } else {
                context.fill(column(b.x, line - h, b.width, h), with: .color(Theme.people))
            }
            if let down, down.indices.contains(i) {
                let d = Columns.height(down[i], of: deepest, room: downRoom, least: 6)
                context.fill(column(b.x, line + 4, b.width, d > 0 ? d : 2), with: .color(d > 0 ? Theme.money : faint))
            }
        }
    }

    /// A label over or under a column, kept inside the graph.
    static func label(_ text: String, at x: CGFloat, y: CGFloat, below: Bool = false, in context: GraphicsContext, width: CGFloat) {
        let t = context.resolve(Text(text).font(.footnote.weight(.semibold)).foregroundStyle(Color.white.opacity(0.82)))
        let size = t.measure(in: CGSize(width: width, height: 40))
        context.draw(t, at: CGPoint(x: min(max(x, size.width / 2), width - size.width / 2), y: y), anchor: below ? .top : .bottom)
    }
}

/// Every day of the period, with the picked one lit.
struct DayColumns: View {
    let up: [Double]
    let before: [Double]
    /// nil when there's no money to show.
    let down: [Double]?
    let upLabel: (Double) -> String
    let downLabel: (Double) -> String
    let days: [String]
    let markers: [MentionDay]
    let index: Int
    let pick: (Int, Bool) -> Void

    private var top: CGFloat { markers.isEmpty ? 24 : 38 }
    private var upRoom: CGFloat { down == nil ? 190 : 150 }
    private var line: CGFloat { top + upRoom }
    private var height: CGFloat { line + (down == nil ? 6 : 88) }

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
        VStack(spacing: 8) {
            Canvas { context, size in
                let width = size.width
                let lit = ColumnDrawing.box(index, of: up.count, in: width)
                let band = max(lit.width, 6)
                context.fill(Path(roundedRect: CGRect(x: lit.midX - band / 2, y: 0, width: band, height: size.height), cornerRadius: min(band / 2, 10), style: .continuous),
                             with: .color(Color(rgb: 0x2F2F32)))
                ColumnDrawing.mirrored(up: up, before: before, down: down, line: line, upRoom: upRoom, downRoom: 62, openLast: true, in: context, width: width)
                // The highest day of each half says how big the rest are.
                if let most = up.max(), most > 0, let i = up.firstIndex(of: most), !markers.contains(where: { abs((days.firstIndex(of: $0.day) ?? -99) - i) < ChartDays.gap(days: days.count) }) {
                    let h = Columns.height(most, of: max(most, before.max() ?? 0), room: upRoom, least: 4)
                    ColumnDrawing.label(upLabel(most), at: ColumnDrawing.box(i, of: up.count, in: width).midX, y: line - h - 4, in: context, width: width)
                }
                if let down, let most = down.max(), most > 0, let i = down.firstIndex(of: most) {
                    ColumnDrawing.label(downLabel(most), at: ColumnDrawing.box(i, of: down.count, in: width).midX, y: line + 70, below: true, in: context, width: width)
                }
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
            let most = max(up.max() ?? 0, before.max() ?? 0)
            ForEach(markers, id: \.day) { m in
                if let i = days.firstIndex(of: m.day), up.indices.contains(i) {
                    let tall = Columns.height(max(up[i], before.indices.contains(i) ? before[i] : 0), of: most, room: upRoom, least: 4)
                    MentionMarker(day: m, on: i == index)
                        .position(x: min(max(ColumnDrawing.box(i, of: up.count, in: g.size.width).midX, 17), g.size.width - 17), y: line - tall - 20)
                }
            }
        }
        .allowsHitTesting(false)
    }

    @ViewBuilder private var dates: some View {
        HStack(spacing: 0) {
            if days.count <= 7 {
                ForEach(Array(days.enumerated()), id: \.offset) { i, d in
                    Text(i == days.count - 1 ? "Today" : Period.date(d)?.formatted(Self.weekday) ?? "").foregroundStyle(i == index ? Theme.ink : Theme.secondary)
                        .lineLimit(1).minimumScaleFactor(0.6).frame(maxWidth: .infinity)
                }
            } else {
                Text(Period.date(days[0])?.formatted(Self.date) ?? "")
                Spacer(minLength: 4)
                Text(Period.date(days[(days.count - 1) / 2])?.formatted(Self.date) ?? "")
                Spacer(minLength: 4)
                Text("Today")
            }
        }
        .font(.footnote).foregroundStyle(Theme.secondary)
    }
}

/// Who posted that day.
private struct MentionMarker: View {
    let day: MentionDay
    let on: Bool
    var body: some View {
        HStack(spacing: -10) {
            if day.avatars.isEmpty {
                Text(day.count > 99 ? "99+" : "\(day.count)").font(.system(size: 13, weight: .bold)).monospacedDigit().foregroundStyle(.black)
                    .minimumScaleFactor(0.7).padding(2).frame(width: 28, height: 28).background(.white, in: Circle())
            } else {
                ForEach(day.avatars.prefix(2), id: \.self) { Avatar(url: $0, letter: "", size: 28) }
            }
        }
        .scaleEffect(on ? 1.2 : 1)
        .animation(.snappy, value: on)
    }
}
