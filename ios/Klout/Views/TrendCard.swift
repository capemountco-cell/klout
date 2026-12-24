import Charts
import SwiftUI

/// The chosen number by day, a second one in bars under it, and everything about
/// the picked day. Two plots on one time axis, so each keeps its own scale.
struct TrendCard: View {
    let overview: Overview
    let metric: Metric
    let mentions: [MentionDay]
    @State private var picked: Int?

    private var days: [String] { overview.points.map(\.day) }
    private var index: Int { min(picked ?? days.count - 1, days.count - 1) }
    private var companion: Metric? {
        let m = metric.isMoney ? Metric.visitors : .revenue
        return overview.points.contains { Summary(point: $0).value(m) > 0 } ? m : nil
    }

    var body: some View {
        if days.isEmpty {
            Text("No data for this period yet.").font(.callout).foregroundStyle(Theme.secondary).panel()
        } else {
            VStack(alignment: .leading, spacing: 14) {
                legend
                MainPlot(overview: overview, metric: metric, markers: ChartDays.markers(mentions, in: days), index: index, showsDates: companion == nil, pick: pick)
                if let companion {
                    CompanionPlot(overview: overview, metric: companion, index: index, pick: pick)
                }
                Hairline()
                DayDetail(overview: overview, index: index, shown: [metric, companion], posts: mentions.first { $0.day == days[index] }?.count ?? 0) { picked = $0 }
            }
            .panel(padding: 16)
            .sensoryFeedback(.selection, trigger: picked)
        }
    }

    /// `exact` while dragging; a tap prefers a marker close to the finger.
    private func pick(_ i: Int, exact: Bool) {
        let i = max(0, min(i, days.count - 1))
        picked = exact ? i : ChartDays.snap(i, to: ChartDays.markers(mentions, in: days), in: days)
    }

    /// The picked day's numbers. They name the colours too, so there's no other legend.
    private var legend: some View {
        VStack(alignment: .leading, spacing: 10) {
            ViewThatFits(in: .horizontal) {
                HStack(alignment: .top, spacing: 16) {
                    figure(metric, line: true, .leading)
                    Spacer(minLength: 0)
                    if let companion { figure(companion, line: false, .trailing) }
                }
                VStack(alignment: .leading, spacing: 10) {
                    figure(metric, line: true, .leading)
                    if let companion { figure(companion, line: false, .leading) }
                }
            }
            if overview.hasBefore {
                HStack(spacing: 7) {
                    HStack(spacing: 4) { ForEach(0..<4, id: \.self) { _ in Circle().fill(Color.white.opacity(0.5)).frame(width: 3, height: 3) } }
                    Text("The period before")
                }
                .font(.subheadline).foregroundStyle(Theme.secondary)
            }
        }
    }

    private func figure(_ m: Metric, line: Bool, _ side: HorizontalAlignment) -> some View {
        VStack(alignment: side, spacing: 2) {
            HStack(spacing: 7) {
                RoundedRectangle(cornerRadius: line ? 5 : 3).fill(m.color).frame(width: 10, height: 10)
                Text(m.label).font(.subheadline).foregroundStyle(Theme.secondary)
            }
            Text(m.format(Summary(point: overview.points[index]).value(m), currency: overview.currency))
                .font(.largeTitle.weight(.semibold)).tracking(-0.6).monospacedDigit().foregroundStyle(Theme.ink)
                .contentTransition(.numericText())
        }
        .fixedSize()
        .accessibilityElement(children: .combine)
    }
}

extension Metric {
    var isMoney: Bool { self == .revenue || self == .rpv || self == .aov }
    var color: Color { isMoney ? Theme.money : Theme.people }

    /// Money is stored in minor units; plot major units so the axis reads right.
    func scale(_ currency: String) -> Double {
        isMoney ? pow(10, Double(Format.digits(currency))) : self == .conversion ? 0.01 : 1
    }
}

private extension Overview {
    var hasBefore: Bool { (before?.count ?? 0) == points.count && previous.pageviews + previous.revenueMinor > 0 }
    func values(_ m: Metric, _ p: [DailyPoint]) -> [Double] { p.map { Summary(point: $0).value(m) / m.scale(currency) } }
}

/// What both plots share: the time axis, the side labels' width, the gestures.
private struct PlotFrame: ViewModifier {
    let days: [String]
    let top: Double
    let ticks: Int
    let suffix: String
    let showsDates: Bool
    let pick: (Int, Bool) -> Void

    static let day: Date.FormatStyle = {
        var s = Date.FormatStyle.dateTime.day().month(.abbreviated)
        s.timeZone = Period.utc.timeZone
        return s
    }()

    func body(content: Content) -> some View {
        content
            // Days are plotted by position, so both plots line up exactly.
            .chartXScale(domain: -0.5...(Double(days.count) - 0.5))
            .chartYScale(domain: 0...top)
            .chartLegend(.hidden)
            .chartXAxis {
                if showsDates {
                    AxisMarks(preset: .aligned, values: ChartDays.labels(days).compactMap { days.firstIndex(of: $0) }.map(Double.init)) { v in
                        AxisValueLabel {
                            if let i = v.as(Double.self), days.indices.contains(Int(i)), let d = Period.date(days[Int(i)]) {
                                Text(d, format: Self.day).font(.footnote).foregroundStyle(Theme.secondary).fixedSize()
                            }
                        }
                    }
                }
            }
            .chartYAxis {
                AxisMarks(position: .trailing, values: .automatic(desiredCount: ticks)) { v in
                    AxisGridLine(stroke: StrokeStyle(lineWidth: 1)).foregroundStyle(Color.white.opacity(0.08))
                    AxisValueLabel {
                        if let n = v.as(Double.self) {
                            Text(n.formatted(.number.notation(.compactName)) + suffix).font(.footnote).monospacedDigit().foregroundStyle(Theme.secondary)
                                .lineLimit(1).minimumScaleFactor(0.7).frame(width: 40, alignment: .leading)
                        }
                    }
                }
            }
            // The whole plot is the target: tap anywhere, or hold and slide.
            .chartGesture { proxy in
                SpatialTapGesture()
                    .onEnded { t in if let x: Double = proxy.value(atX: t.location.x) { pick(Int(x.rounded()), false) } }
                    .simultaneously(with: LongPressGesture(minimumDuration: 0.18).sequenced(before: DragGesture(minimumDistance: 0))
                        .onChanged { g in
                            if case .second(true, let drag?) = g, let x: Double = proxy.value(atX: drag.location.x) { pick(Int(x.rounded()), true) }
                        })
            }
    }
}

private struct MainPlot: View {
    let overview: Overview
    let metric: Metric
    let markers: [MentionDay]
    let index: Int
    let showsDates: Bool
    let pick: (Int, Bool) -> Void

    var body: some View {
        let values = overview.values(metric, overview.points)
        let before = overview.hasBefore ? overview.values(metric, overview.before ?? []) : []
        let days = overview.points.map(\.day)
        // Room above the highest point for the pictures.
        let top = max((values + before).max() ?? 0, metric == .conversion ? 5 : 1) * (markers.isEmpty ? 1.1 : 1.3)
        Chart {
            RuleMark(x: .value("Day", Double(index))).foregroundStyle(Color.white.opacity(0.4)).lineStyle(StrokeStyle(lineWidth: 1))
            if values.indices.contains(index) {
                PointMark(x: .value("Day", Double(index)), y: .value(metric.label, values[index])).foregroundStyle(metric.color.opacity(0.3)).symbolSize(380)
                PointMark(x: .value("Day", Double(index)), y: .value(metric.label, values[index])).foregroundStyle(Color.white).symbolSize(95)
            }
        }
        .modifier(PlotFrame(days: days, top: top, ticks: 4, suffix: metric == .conversion ? "%" : "", showsDates: showsDates, pick: pick))
        .chartBackground { proxy in
            GeometryReader { g in
                if let anchor = proxy.plotFrame {
                    let plot = g[anchor]
                    let place = { (v: [Double]) in
                        v.enumerated().compactMap { i, y in proxy.position(for: (x: Double(i), y: y)).map { CGPoint(x: plot.minX + $0.x, y: plot.minY + $0.y) } }
                    }
                    let now = place(values), then = place(before)
                    Canvas { context, _ in
                        context.stroke(LineShape.path(then, floor: plot.maxY), with: .color(.white.opacity(0.38)), style: LineShape.dots(2))
                        LineShape.draw(now, floor: plot.maxY, color: metric.color, width: 3, in: context)
                    }
                }
            }
        }
        .chartOverlay { proxy in
            GeometryReader { g in
                if let anchor = proxy.plotFrame {
                    let plot = g[anchor]
                    ForEach(markers, id: \.day) { m in
                        if let i = days.firstIndex(of: m.day), let p = proxy.position(for: (x: Double(i), y: values[i])) {
                            MentionMarker(day: m, on: i == index)
                                .position(x: min(max(plot.minX + p.x, 18), plot.maxX - 8), y: max(plot.minY + p.y - 26, 18))
                        }
                    }
                }
            }
            .allowsHitTesting(false)
        }
        .frame(height: 230)
        .accessibilityElement()
        .accessibilityLabel("\(metric.label) by day")
        .accessibilityValue("\(values.count) days, last \(metric.format((values.last ?? 0) * metric.scale(overview.currency), currency: overview.currency))")
        .accessibilityHint("Use the previous day and next day buttons to read each day")
        .accessibilityIdentifier("chart")
    }
}

private struct CompanionPlot: View {
    let overview: Overview
    let metric: Metric
    let index: Int
    let pick: (Int, Bool) -> Void

    var body: some View {
        let values = overview.values(metric, overview.points)
        let count = values.count
        let bar: CGFloat = count <= 7 ? 20 : count <= 31 ? 6 : 2
        Chart {
            ForEach(values.indices, id: \.self) { i in
                if values[i] > 0 {
                    BarMark(x: .value("Day", Double(i)), y: .value(metric.label, values[i]), width: .fixed(bar))
                        .foregroundStyle(metric.color.opacity(i == index ? 1 : 0.6))
                        .clipShape(UnevenRoundedRectangle(topLeadingRadius: bar / 2, topTrailingRadius: bar / 2))
                } else {
                    // A quiet day still has its place on the line.
                    PointMark(x: .value("Day", Double(i)), y: .value(metric.label, 0)).foregroundStyle(Color.white.opacity(0.25)).symbolSize(count <= 31 ? 7 : 2)
                }
            }
            RuleMark(x: .value("Day", Double(index))).foregroundStyle(Color.white.opacity(0.4)).lineStyle(StrokeStyle(lineWidth: 1))
        }
        .modifier(PlotFrame(days: overview.points.map(\.day), top: max(values.max() ?? 0, 1) * 1.1, ticks: 2, suffix: "", showsDates: true, pick: pick))
        .frame(height: 110)
        .accessibilityHidden(true)
    }
}

/// Who posted that day, sitting on the line.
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

struct Avatar: View {
    let url: String?
    let letter: String
    let size: CGFloat
    var body: some View {
        AsyncImage(url: url.flatMap(URL.init)) { $0.resizable().scaledToFill() } placeholder: {
            ZStack {
                Color(rgb: 0x3A3A3E)
                Text(letter).font(.system(size: size * 0.42, weight: .semibold)).foregroundStyle(.white)
            }
        }
        .frame(width: size, height: size)
        .clipShape(Circle())
        .overlay(Circle().strokeBorder(.white.opacity(size < 40 ? 1 : 0.15), lineWidth: size < 40 ? 2 : 1))
        .accessibilityHidden(true)
    }
}

/// The picked day in numbers, with its posts.
private struct DayDetail: View {
    let overview: Overview
    let index: Int
    /// Already above the chart.
    let shown: [Metric?]
    let posts: Int
    let go: (Int) -> Void
    @Environment(AppModel.self) private var model
    @State private var list: [Mention] = []
    @State private var error: String?

    private var point: DailyPoint { overview.points[index] }
    private struct Key: Equatable { let day: String; let count: Int }

    var body: some View {
        let isToday = index == overview.points.count - 1
        VStack(alignment: .leading, spacing: 14) {
            HStack(spacing: 8) {
                CircleButton(icon: "chevron.left", label: "Previous day") { go(index - 1) }.disabled(index == 0)
                VStack(spacing: 2) {
                    Text(Self.title(point.day)).font(.headline).foregroundStyle(Theme.ink).lineLimit(1).minimumScaleFactor(0.7)
                    if isToday { Text("Today so far").font(.subheadline).foregroundStyle(Theme.secondary) }
                }
                .frame(maxWidth: .infinity)
                .accessibilityElement(children: .combine)
                .accessibilityIdentifier("pickedDay")
                CircleButton(icon: "chevron.right", label: "Next day") { go(index + 1) }.disabled(isToday)
            }
            VStack(spacing: 0) {
                ForEach([Metric.visitors, .revenue, .rpv, .conversion].filter { !shown.contains($0) }) { m in
                    HStack(spacing: 10) {
                        Text(m.label).foregroundStyle(Theme.secondary)
                        Spacer(minLength: 8)
                        Text(m.format(Summary(point: point).value(m), currency: overview.currency)).fontWeight(.semibold).monospacedDigit().foregroundStyle(Theme.ink)
                    }
                    .font(.body).frame(minHeight: 36)
                    .accessibilityElement(children: .combine)
                }
            }
            if posts > 0 {
                Hairline()
                Text(posts == 1 ? "1 post on X" : "\(Format.count(posts)) posts on X").font(.headline).foregroundStyle(Theme.ink)
                if let error { Text(error).font(.callout).foregroundStyle(Theme.secondary) }
                if list.isEmpty, error == nil { ProgressView().tint(.white).frame(maxWidth: .infinity, minHeight: 72) }
                VStack(spacing: 0) { ForEach(list.prefix(3)) { PostRow(post: $0, lines: 3) } }
                if list.count > 3 {
                    NavigationLink("See all posts") { PostsView(title: Self.title(point.day), posts: list) }.buttonStyle(PillButton(kind: .secondary))
                }
            }
        }
        .task(id: Key(day: point.day, count: posts)) {
            (list, error) = ([], nil)
            guard posts > 0 else { return }
            // Sliding across days shouldn't ask the server for every one.
            try? await Task.sleep(for: .milliseconds(250))
            guard !Task.isCancelled else { return }
            do { list = try await model.posts(day: point.day) } catch {
                if !Task.isCancelled { self.error = AppModel.text(error) }
            }
        }
    }

    static func title(_ day: String) -> String {
        var s = Date.FormatStyle.dateTime.weekday(.wide).day().month(.wide)
        s.timeZone = Period.utc.timeZone
        return Period.date(day)?.formatted(s) ?? day
    }
}

/// Opens the post on X; the whole row is the button.
struct PostRow: View {
    let post: Mention
    var lines: Int?
    var body: some View {
        Link(destination: post.link) {
            HStack(alignment: .top, spacing: 12) {
                Avatar(url: post.avatar, letter: String(post.name.prefix(1)).uppercased(), size: 44)
                VStack(alignment: .leading, spacing: 4) {
                    HStack(spacing: 6) {
                        Text(post.name).fontWeight(.semibold).foregroundStyle(Theme.ink).layoutPriority(1)
                        Text("@\(post.handle)").foregroundStyle(Theme.secondary)
                    }
                    .font(.callout).lineLimit(1)
                    Text(post.body).font(.body).foregroundStyle(Theme.ink).lineLimit(lines).multilineTextAlignment(.leading)
                    Text("\(post.postedAt.formatted(.dateTime.hour().minute())) · \(Format.count(post.views)) views · \(Format.count(post.likes)) likes")
                        .font(.subheadline).monospacedDigit().foregroundStyle(Theme.secondary)
                }
                Spacer(minLength: 0)
            }
            .padding(.vertical, 12)
            .contentShape(Rectangle())
        }
        .buttonStyle(PressableCard())
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isLink)
        .accessibilityHint("Opens the post on X")
        .accessibilityIdentifier("post")
    }
}

private struct PostsView: View {
    let title: String
    let posts: [Mention]
    var body: some View {
        ScrollView {
            LazyVStack(spacing: 0) {
                ForEach(posts) { p in
                    PostRow(post: p)
                    if p.id != posts.last?.id { Hairline() }
                }
            }
            .padding(.horizontal, 18).panel(padding: 0).padding(Theme.gutter)
        }
        .detailPage(title)
    }
}

/// Picks the phrase to look for on X.
struct FollowSheet: View {
    @State var siteID: UUID?
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var term = ""
    @State private var busy = false
    @State private var error: String?

    private var site: Site? { model.sites.first { $0.id == siteID } ?? model.sites.first }
    private var trimmed: String { term.replacingOccurrences(of: "\"", with: "").trimmingCharacters(in: .whitespacesAndNewlines) }
    /// The domain and the name in front of it: what people actually type.
    private var ideas: [String] {
        guard let domain = site?.domain else { return [] }
        return [domain.split(separator: ".").first.map(String.init), domain].compactMap { $0 }.filter { $0.count > 1 }
    }

    var body: some View {
        FormSheet(eyebrow: "Posts on X", title: "What should Klout look for?", detail: "Your brand, your domain or your @handle. Klout searches every hour.",
                  action: "Follow", enabled: (2...80).contains(trimmed.count) && site != nil, busy: busy, submit: save) {
            GlassField(label: "Phrase", prompt: "xtube", text: $term, id: "phrase")
                .textInputAutocapitalization(.never).autocorrectionDisabled()
                .submitLabel(.done)
            if !ideas.isEmpty {
                VStack(alignment: .leading, spacing: 10) {
                    Eyebrow("Suggestions")
                    Chips(options: ideas.map { ($0, $0) }, selection: $term, scrolls: true)
                }
            }
            if model.sites.count > 1 {
                PickRow(label: "Website", options: model.sites.map { (UUID?.some($0.id), $0.name) }, selection: $siteID)
                    .padding(.horizontal, 20).panel(padding: 0)
            }
        }
        .onAppear { siteID = site?.id }
        .errorAlert($error)
    }

    private func save() {
        guard let site, !busy else { return }
        busy = true
        Task {
            defer { busy = false }
            do {
                try await model.follow(trimmed, site: site.id)
                dismiss()
            } catch { self.error = AppModel.text(error) }
        }
    }
}
