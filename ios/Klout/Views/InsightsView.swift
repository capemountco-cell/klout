import SwiftUI

/// Unusual days, on the overview.
struct InsightsSection: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        if let days = model.insightDays {
            let all = model.insights
            VStack(alignment: .leading, spacing: 0) {
                CardHeader(title: "Insights", count: all.isEmpty ? nil : all.count) {
                    if all.count > 2 {
                        NavigationLink { AllInsights() } label: { HeaderLink("View all") }.buttonStyle(PressableCard()).accessibilityIdentifier("allInsights")
                    }
                }
                VStack(alignment: .leading, spacing: 0) {
                    if all.isEmpty {
                        let left = Insights.daysToGo(days)
                        Text(left > 0 ? "Klout is learning what a normal day looks like. Unusual days show up here after \(left == 1 ? "1 more day" : "\(left) more days") of visits."
                                      : "No unusual days in the last 4 weeks.")
                            .quiet().padding(.vertical, 8).cardRow()
                    }
                    ForEach(all.prefix(2)) { InsightRow(insight: $0) }
                }
                .padding(.vertical, 4)
            }
            .panel(padding: 0)
        }
    }
}

private struct AllInsights: View {
    @Environment(AppModel.self) private var model
    var body: some View {
        ScrollView {
            VStack(spacing: 0) { ForEach(model.insights) { InsightRow(insight: $0) } }.padding(.vertical, 4).panel(padding: 0).padding(Theme.gutter)
        }
        .detailPage("Insights")
    }
}

private extension Insight {
    var date: String {
        var s = Date.FormatStyle.dateTime.weekday(.wide).day().month(.wide)
        s.timeZone = Period.utc.timeZone
        return isToday ? "Today" : Period.date(day).map { $0.formatted(s) } ?? day
    }
    var color: Color { measure == .revenue ? Theme.money : Theme.people }
    var flag: Color { up ? Theme.positive : Theme.negative }
}

private struct InsightRow: View {
    let insight: Insight
    @Environment(AppModel.self) private var model

    var body: some View {
        NavigationLink { InsightPage(insight: insight) } label: {
            HStack(spacing: 10) {
                Tile(icon: insight.up ? "arrow.up" : "arrow.down", color: insight.flag)
                HStack(alignment: .firstTextBaseline, spacing: 7) {
                    Text(insight.title).font(.subheadline.weight(.medium)).foregroundStyle(Theme.ink)
                    Text(insight.isToday ? "Today" : Period.date(insight.day)?.formatted(DayColumns.date) ?? "").quiet()
                }
                .lineLimit(1)
                if !model.seenInsights.contains(insight.id) { Circle().fill(Theme.people).frame(width: 7, height: 7).accessibilityLabel("New") }
                Spacer(minLength: 4)
                Chip(insight.measure.text(insight.actual, currency: model.sites.first { $0.id == insight.siteId }?.currency ?? model.currency), color: insight.flag)
            }
            .cardRow()
        }
        .buttonStyle(RowStyle())
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier("insight")
    }
}

private struct InsightPage: View {
    let insight: Insight
    @Environment(AppModel.self) private var model
    @State private var segments: [InsightSegment]?
    @State private var error: String?

    private var currency: String { model.sites.first { $0.id == insight.siteId }?.currency ?? model.currency }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 10) {
                VStack(alignment: .leading, spacing: 4) {
                    Headline(insight.title)
                    Text("\(insight.date) · \(model.siteName(insight.siteId))").quiet()
                    Text(insight.explanation(currency: currency)).font(.subheadline).foregroundStyle(Theme.ink.opacity(0.85)).padding(.top, 4)
                }
                .padding(.horizontal, 4).padding(.bottom, 4)
                VStack(alignment: .leading, spacing: 0) {
                    InsightChart(insight: insight, label: insight.measure.text(insight.actual, currency: currency)).padding(14)
                    CardFooter {
                        key("Expected") { Capsule().fill(Theme.empty).frame(width: 6, height: 14) }
                        Spacer(minLength: 4)
                        key(insight.measure.title) { Circle().fill(insight.color).frame(width: 8, height: 8) }
                        Spacer(minLength: 4)
                        key("Unusual day") { Circle().fill(insight.flag).frame(width: 11, height: 11) }
                    }
                }
                .panel(padding: 0)
                VStack(alignment: .leading, spacing: 0) {
                    CardHeader(title: insight.up ? "What drove it" : "What fell")
                    drivers.padding(.vertical, 4)
                }
                .panel(padding: 0)
            }
            .padding(Theme.gutter)
        }
        .detailPage("Insight")
        .onAppear { model.markSeen(insight) }
        .task {
            do { segments = Insights.segments(try await model.segments(of: insight), of: insight) } catch {
                if !Task.isCancelled { self.error = AppModel.text(error) }
            }
        }
    }

    private func key<Mark: View>(_ text: String, @ViewBuilder mark: () -> Mark) -> some View {
        HStack(spacing: 6) {
            mark()
            Text(text).oneLine()
        }
        .accessibilityElement(children: .combine)
    }

    @ViewBuilder private var drivers: some View {
        if let error {
            Text(error).quiet().cardRow()
        } else if let segments {
            if segments.isEmpty { Text("No single source, country, device or page explains it.").quiet().cardRow() }
            ForEach(segments) { s in
                HStack(spacing: 10) {
                    VStack(alignment: .leading, spacing: 1) {
                        Text(Dimension(rawValue: s.dimension)?.label(for: s.key) ?? s.key).font(.subheadline.weight(.medium)).foregroundStyle(Theme.ink).lineLimit(1).truncationMode(.middle)
                        Text(Self.names[s.dimension] ?? s.dimension).quiet()
                    }
                    Spacer(minLength: 8)
                    Text("usually \(insight.measure.text(s.usual, currency: currency))").quiet().monospacedDigit()
                    Chip(insight.measure.text(s.value, currency: currency), color: insight.flag)
                }
                .cardRow(minHeight: 54)
                .accessibilityElement(children: .combine)
                .accessibilityIdentifier("driver")
            }
        } else {
            ProgressView().tint(.white).frame(maxWidth: .infinity, minHeight: 80)
        }
    }

    private static let names = ["utm_source": "Source", "country": "Country", "device": "Device", "page": "First page"]
}

/// The range Klout expected each day as a grey pill, and where the day landed.
private struct InsightChart: View {
    let insight: Insight
    let label: String

    var body: some View {
        let points = insight.points
        let most = points.map { max($0.actual, $0.range?.high ?? 0) }.max() ?? 1
        let least = points.map { min($0.actual, $0.range?.low ?? $0.actual) }.min() ?? 0
        VStack(spacing: 8) {
            Canvas { context, size in
                let spread = max(most - least, 1)
                // Dots, not bars, so the scale doesn't have to start at zero.
                let y = { (v: Double) in 12 + CGFloat((most - v) / spread) * (size.height - 24) }
                for (i, p) in points.enumerated() {
                    let b = ColumnDrawing.bar(i, of: points.count, in: size.width), x = b.x + b.width / 2, last = i == points.count - 1
                    if let r = p.range {
                        if last {
                            var stem = Path()
                            stem.move(to: CGPoint(x: x, y: y(min(max(p.actual, r.low), r.high))))
                            stem.addLine(to: CGPoint(x: x, y: y(p.actual)))
                            context.stroke(stem, with: .color(insight.flag), lineWidth: 3)
                        }
                        context.fill(ColumnDrawing.column(b.x, y(r.high), b.width, max(y(r.low) - y(r.high), 4)), with: .color(Theme.empty))
                    }
                    let radius: CGFloat = last ? 6 : 3.5
                    context.fill(Path(ellipseIn: CGRect(x: x - radius, y: y(p.actual) - radius, width: radius * 2, height: radius * 2)), with: .color(last ? insight.flag : insight.color))
                    if last {
                        context.draw(Text(label).font(.subheadline.weight(.semibold)).foregroundStyle(Theme.ink), at: CGPoint(x: x - 16, y: y(p.actual)), anchor: .trailing)
                    }
                }
            }
            .frame(height: 160)
            HStack {
                Text(date(points.first?.day))
                Spacer()
                Text(date(points.last?.day))
            }
            .font(.caption).foregroundStyle(Theme.secondary)
        }
        .accessibilityElement()
        .accessibilityLabel("\(insight.measure.title) next to the range Klout expected, day by day")
    }

    private func date(_ day: String?) -> String { day.flatMap(Period.date)?.formatted(DayColumns.date) ?? "" }
}
