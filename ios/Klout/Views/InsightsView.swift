import SwiftUI

/// Unusual days, on the overview.
struct InsightsSection: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        if let days = model.insightDays {
            VStack(alignment: .leading, spacing: 14) {
                SectionTitle("Insights")
                let all = model.insights
                if all.isEmpty {
                    let left = Insights.daysToGo(days)
                    Notice(icon: "chart.line.uptrend.xyaxis", text: left > 0
                        ? "Klout is learning what a normal day looks like. After \(left == 1 ? "1 more day" : "\(left) more days") of visits, unusual days show up here."
                        : "No unusual days in the last 4 weeks.")
                }
                ForEach(all.prefix(2)) { InsightCard(insight: $0) }
                if all.count > 2 {
                    NavigationLink("View all insights") { AllInsights() }.buttonStyle(PillButton(kind: .secondary)).accessibilityIdentifier("allInsights")
                }
            }
            .padding(.top, 16)
        }
    }
}

private struct AllInsights: View {
    @Environment(AppModel.self) private var model
    var body: some View {
        ScrollView {
            LazyVStack(spacing: 14) { ForEach(model.insights) { InsightCard(insight: $0) } }.padding(Theme.gutter)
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

private struct InsightCard: View {
    let insight: Insight
    @Environment(AppModel.self) private var model

    var body: some View {
        NavigationLink { InsightPage(insight: insight) } label: {
            HStack(spacing: 14) {
                Image(systemName: insight.up ? "arrow.up.right" : "arrow.down.right")
                    .font(.headline).foregroundStyle(.black).frame(width: 44, height: 44).background(insight.flag, in: Circle())
                VStack(alignment: .leading, spacing: 4) {
                    HStack(spacing: 8) {
                        Text(insight.title).font(.headline).foregroundStyle(Theme.ink)
                        if !model.seenInsights.contains(insight.id) {
                            Text("New").font(.footnote.weight(.bold)).foregroundStyle(.black)
                                .padding(.horizontal, 8).padding(.vertical, 3).background(.white, in: Capsule())
                        }
                    }
                    Text(model.selectedSites.count > 1 ? "\(insight.date) · \(model.siteName(insight.siteId))" : insight.date)
                        .font(.subheadline).foregroundStyle(Theme.secondary)
                }
                .multilineTextAlignment(.leading)
                Spacer(minLength: 0)
                Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(Theme.secondary)
            }
            .panel(padding: 16)
            .contentShape(Rectangle())
        }
        .buttonStyle(PressableCard())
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
            VStack(alignment: .leading, spacing: 18) {
                VStack(alignment: .leading, spacing: 8) {
                    Text("\(insight.date) · \(model.siteName(insight.siteId))").font(.subheadline).foregroundStyle(Theme.secondary)
                    Headline(insight.title)
                    Text(insight.explanation(currency: currency)).font(.body).foregroundStyle(Theme.ink)
                }
                VStack(alignment: .leading, spacing: 16) {
                    InsightChart(insight: insight, label: insight.measure.text(insight.actual, currency: currency))
                    VStack(alignment: .leading, spacing: 10) {
                        key("What Klout expected") { Capsule().fill(ColumnDrawing.ghost).frame(width: 12, height: 22) }
                        key(insight.measure.title) { Circle().fill(insight.color).frame(width: 10, height: 10) }
                        key("The unusual day") { Circle().fill(insight.flag).frame(width: 16, height: 16) }
                    }
                }
                .panel(padding: 16)
                SectionTitle(insight.up ? "What drove it" : "What fell").padding(.top, 8)
                drivers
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
        HStack(spacing: 10) {
            mark().frame(width: 24)
            Text(text).font(.subheadline).foregroundStyle(Theme.ink)
        }
        .accessibilityElement(children: .combine)
    }

    @ViewBuilder private var drivers: some View {
        if let error {
            Notice(icon: "wifi.exclamationmark", text: error)
        } else if let segments {
            if segments.isEmpty {
                Text("No single source, country, device or page explains it.").font(.callout).foregroundStyle(Theme.secondary)
            }
            ForEach(segments) { s in
                let dimension = Dimension(rawValue: s.dimension)
                HStack(alignment: .firstTextBaseline, spacing: 12) {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(Self.names[s.dimension] ?? s.dimension).font(.subheadline).foregroundStyle(Theme.secondary)
                        Text(dimension?.label(for: s.key) ?? s.key).font(.title3.weight(.semibold)).foregroundStyle(Theme.ink)
                    }
                    Spacer(minLength: 8)
                    VStack(alignment: .trailing, spacing: 4) {
                        Text(insight.measure.text(s.value, currency: currency)).font(.title2.weight(.semibold)).monospacedDigit().foregroundStyle(Theme.ink)
                        Text("usually \(insight.measure.text(s.usual, currency: currency))").font(.subheadline).monospacedDigit().foregroundStyle(Theme.secondary)
                    }
                }
                .panel(padding: 16)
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
                        context.fill(ColumnDrawing.column(b.x, y(r.high), b.width, max(y(r.low) - y(r.high), 4)), with: .color(ColumnDrawing.ghost))
                    }
                    let radius: CGFloat = last ? 9 : 5
                    context.fill(Path(ellipseIn: CGRect(x: x - radius, y: y(p.actual) - radius, width: radius * 2, height: radius * 2)), with: .color(last ? insight.flag : insight.color))
                    if last {
                        context.draw(Text(label).font(.subheadline.weight(.semibold)).foregroundStyle(Theme.ink), at: CGPoint(x: x - 16, y: y(p.actual)), anchor: .trailing)
                    }
                }
            }
            .frame(height: 200)
            HStack {
                Text(date(points.first?.day))
                Spacer()
                Text(date(points.last?.day))
            }
            .font(.footnote).foregroundStyle(Theme.secondary)
        }
        .accessibilityElement()
        .accessibilityLabel("\(insight.measure.title) next to the range Klout expected, day by day")
    }

    private func date(_ day: String?) -> String { day.flatMap(Period.date)?.formatted(DayColumns.date) ?? "" }
}
