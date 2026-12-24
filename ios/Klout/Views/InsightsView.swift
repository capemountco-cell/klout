import Charts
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
                    Text(insight.title).font(.largeTitle.weight(.semibold)).tracking(-0.6).foregroundStyle(Theme.ink)
                        .accessibilityAddTraits(.isHeader)
                    Text(insight.explanation(currency: currency)).font(.body).foregroundStyle(Theme.ink)
                }
                VStack(alignment: .leading, spacing: 16) {
                    InsightChart(insight: insight, scale: insight.measure == .revenue ? pow(10, Double(Format.digits(currency))) : 1)
                    VStack(alignment: .leading, spacing: 10) {
                        key(insight.measure.title) { Capsule().fill(insight.color).frame(width: 20, height: 4) }
                        key("Unusual day") { Circle().fill(insight.flag).frame(width: 12, height: 12) }
                        key("Expected") { HStack(spacing: 4) { ForEach(0..<3, id: \.self) { _ in Circle().fill(Color.white.opacity(0.6)).frame(width: 3, height: 3) } } }
                        key("Expected range") { RoundedRectangle(cornerRadius: 3).fill(Color.white.opacity(0.16)).frame(width: 20, height: 12) }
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

private struct InsightChart: View {
    let insight: Insight
    let scale: Double

    var body: some View {
        let points = Array(insight.points.enumerated())
        let top = insight.points.map { max($0.actual, $0.range?.high ?? 0) }.max() ?? 1
        let days = insight.points.map(\.day)
        Chart {
            ForEach(points, id: \.offset) { i, p in
                if let r = p.range {
                    AreaMark(x: .value("Day", i), yStart: .value("Low", r.low / scale), yEnd: .value("High", r.high / scale))
                        .foregroundStyle(Color.white.opacity(0.13)).interpolationMethod(.monotone)
                }
            }
            ForEach(points, id: \.offset) { i, p in
                if let r = p.range {
                    LineMark(x: .value("Day", i), y: .value("Expected", r.expected / scale), series: .value("Line", "expected"))
                        .foregroundStyle(Color.white.opacity(0.6)).lineStyle(LineShape.dots(2)).interpolationMethod(.monotone)
                }
            }
            ForEach(points, id: \.offset) { i, p in
                LineMark(x: .value("Day", i), y: .value("Actual", p.actual / scale), series: .value("Line", "actual"))
                    .foregroundStyle(insight.color).lineStyle(StrokeStyle(lineWidth: 3, lineCap: .round, lineJoin: .round)).interpolationMethod(.monotone)
            }
            PointMark(x: .value("Day", days.count - 1), y: .value("Actual", insight.actual / scale)).foregroundStyle(Color.white).symbolSize(190)
            PointMark(x: .value("Day", days.count - 1), y: .value("Actual", insight.actual / scale)).foregroundStyle(insight.flag).symbolSize(100)
        }
        .chartXScale(domain: -0.3...(Double(days.count) - 0.7))
        .chartYScale(domain: 0...(max(top / scale, 1) * 1.08))
        .chartLegend(.hidden)
        .chartXAxis {
            AxisMarks(preset: .aligned, values: ChartDays.labels(days).compactMap { days.firstIndex(of: $0) }) { v in
                AxisValueLabel {
                    if let i = v.as(Int.self), days.indices.contains(i), let d = Period.date(days[i]) {
                        Text(d, format: PlotFrame.day).font(.footnote).foregroundStyle(Theme.secondary).fixedSize()
                    }
                }
            }
        }
        .chartYAxis {
            AxisMarks(position: .trailing, values: .automatic(desiredCount: 3)) { v in
                AxisGridLine(stroke: StrokeStyle(lineWidth: 1)).foregroundStyle(Color.white.opacity(0.08))
                AxisValueLabel {
                    if let n = v.as(Double.self) { Text(n.formatted(.number.notation(.compactName))).font(.footnote).monospacedDigit().foregroundStyle(Theme.secondary) }
                }
            }
        }
        .frame(height: 230)
        .accessibilityElement()
        .accessibilityLabel("\(insight.measure.title) next to the range Klout expected, day by day")
    }
}
