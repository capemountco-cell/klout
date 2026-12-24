import Charts
import SwiftUI

struct OverviewView: View {
    @Environment(AppModel.self) private var model
    @AppStorage("metric") private var metricID = Metric.revenue.rawValue
    @AppStorage("dimension") private var dimensionID = Dimension.source.rawValue

    private var metric: Metric { Metric(rawValue: metricID) ?? .revenue }
    private var dimension: Dimension { Dimension(rawValue: dimensionID) ?? .source }
    private struct Scope: Equatable { let site: UUID?; let period: Period; let count: Int }

    var body: some View {
        @Bindable var model = model
        NavigationStack {
            Screen(refresh: { await model.loadSites(); await model.loadOverview() }) {
                ScopeMenu()
            } content: {
                Chips(options: Period.allCases.map { ($0, $0.label) }, selection: $model.period)
                if let error = model.overviewError { Notice(icon: "wifi.exclamationmark", text: error) }
                if let o = model.overview {
                    content(o)
                } else if model.overviewError == nil {
                    ProgressView().controlSize(.large).tint(.white).frame(maxWidth: .infinity, minHeight: 320)
                }
            }
            .task(id: Scope(site: model.siteID, period: model.period, count: model.sites.count)) { await model.loadOverview() }
        }
    }

    @ViewBuilder private func content(_ o: Overview) -> some View {
        let change = o.current.change(metric, from: o.previous)
        VStack(alignment: .leading, spacing: 6) {
            Eyebrow(metric.label)
            Text(metric.format(o.current.value(metric), currency: o.currency, compact: false))
                .font(.system(size: 60, weight: .semibold)).tracking(-1.5).monospacedDigit()
                .lineLimit(1).minimumScaleFactor(0.5).foregroundStyle(Theme.ink)
                .contentTransition(.numericText())
            if let change {
                Text("\(Text(Format.change(change)).foregroundStyle(Theme.ink).fontWeight(.semibold)) vs. the period before")
                    .font(.callout).monospacedDigit().foregroundStyle(Theme.secondary)
            }
        }
        .padding(.top, 12)
        .accessibilityElement(children: .combine)

        TrendChart(points: o.points, metric: metric, currency: o.currency).panel()

        LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 12), count: 2), spacing: 12) {
            ForEach(Metric.allCases) { m in tile(m, o) }
        }
        .sensoryFeedback(.selection, trigger: metricID)

        SectionTitle("Where visitors come from and go").padding(.top, 16)
        Chips(options: Dimension.allCases.map { ($0.rawValue, $0.title) }, selection: $dimensionID, scrolls: true)
        BarList(rows: (o.breakdowns[dimension.rawValue] ?? []).map { .init(id: $0.key, label: dimension.label(for: $0.key), value: $0.visitors) },
                empty: dimension == .goal ? "No goals reached yet. Add goals from a site's page." : "No visits in this period.")
            .panel(padding: 14)

        SectionTitle("Each visit").padding(.top, 16)
        LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 12), count: 2), spacing: 12) {
            Fact(label: "Bounce rate", value: Format.percent(o.totals.sessions > 0 ? Double(o.totals.bouncedSessions) / Double(o.totals.sessions) : 0))
            Fact(label: "Average visit", value: Format.duration(o.totals.avgDurationSeconds))
            Fact(label: "Orders", value: Format.count(o.current.purchases))
            Fact(label: "Goals reached", value: Format.count(o.totals.goalCompletions))
        }

        if o.mixedCurrency {
            Text("Revenue covers only your \(o.currency) sites. Pick one site to see another currency.")
                .font(.subheadline).foregroundStyle(Theme.secondary)
        }
    }

    /// Tapping a tile puts that number on top and in the chart.
    private func tile(_ m: Metric, _ o: Overview) -> some View {
        let on = m == metric
        return Button { withAnimation(.snappy) { metricID = m.rawValue } } label: {
            VStack(alignment: .leading, spacing: 8) {
                Text(m.label).font(.subheadline.weight(.medium)).foregroundStyle(on ? Color.black.opacity(0.65) : Theme.secondary).lineLimit(1).minimumScaleFactor(0.8)
                Text(m.format(o.current.value(m), currency: o.currency, compact: true))
                    .font(.title.weight(.semibold)).monospacedDigit().lineLimit(1).minimumScaleFactor(0.6)
                    .foregroundStyle(on ? Color.black : Theme.ink)
            }
            .frame(maxWidth: .infinity, minHeight: 96, alignment: .leading)
            .padding(.horizontal, 18)
            .background(on ? Color.white : Theme.panel, in: RoundedRectangle(cornerRadius: Theme.radius, style: .continuous))
            .overlay { if !on { RoundedRectangle(cornerRadius: Theme.radius, style: .continuous).strokeBorder(Theme.hairline, lineWidth: 1) } }
            .contentShape(Rectangle())
        }
        .buttonStyle(PressableCard())
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(on ? [.isButton, .isSelected] : .isButton)
        .accessibilityIdentifier("metric-\(m.rawValue)")
    }
}

/// One metric per day. Touch and drag to read a day.
struct TrendChart: View {
    let points: [DailyPoint]
    let metric: Metric
    let currency: String
    @State private var selected: Date?

    private struct Item: Identifiable { let date: Date; let value: Double; var id: Date { date } }
    private var items: [Item] {
        points.compactMap { p in Period.date(p.day).map { Item(date: $0, value: Summary(point: p).value(metric)) } }
    }
    /// Money is stored in minor units; plot major units so the axis reads right.
    private var scale: Double {
        switch metric {
        case .revenue, .rpv, .aov: pow(10, Double(Format.digits(currency)))
        case .conversion: 0.01
        default: 1
        }
    }
    private static let utcDay: Date.FormatStyle = {
        var s = Date.FormatStyle.dateTime.day().month(.abbreviated)
        s.timeZone = Period.utc.timeZone
        return s
    }()

    var body: some View {
        let items = items
        let picked = selected.flatMap { s in items.min { abs($0.date.timeIntervalSince(s)) < abs($1.date.timeIntervalSince(s)) } }
        VStack(alignment: .leading, spacing: 8) {
            Text(picked.map { "\($0.date.formatted(Self.utcDay)): \(metric.format($0.value, currency: currency))" } ?? "By day. Touch the chart to read one.")
                .font(.subheadline).monospacedDigit().foregroundStyle(Theme.secondary)
            Chart {
                ForEach(items) { i in
                    AreaMark(x: .value("Day", i.date), y: .value(metric.label, i.value / scale))
                        .foregroundStyle(LinearGradient(colors: [Theme.accent.opacity(0.4), Theme.accent.opacity(0)], startPoint: .top, endPoint: .bottom))
                    LineMark(x: .value("Day", i.date), y: .value(metric.label, i.value / scale))
                        .foregroundStyle(Theme.accent)
                        .lineStyle(StrokeStyle(lineWidth: 3, lineCap: .round, lineJoin: .round))
                }
                if let picked {
                    RuleMark(x: .value("Day", picked.date)).foregroundStyle(Color.white.opacity(0.5)).lineStyle(StrokeStyle(lineWidth: 1))
                    PointMark(x: .value("Day", picked.date), y: .value(metric.label, picked.value / scale))
                        .foregroundStyle(Theme.accent).symbolSize(120)
                }
            }
            .chartYScale(domain: 0...max((items.map(\.value).max() ?? 0) / scale * 1.1, metric == .conversion ? 5 : 1))
            .chartXSelection(value: $selected)
            .chartXAxis {
                AxisMarks(preset: .aligned, values: .automatic(desiredCount: 4)) { _ in
                    AxisValueLabel(format: Self.utcDay).font(.footnote).foregroundStyle(Theme.secondary)
                }
            }
            .chartYAxis {
                AxisMarks(values: .automatic(desiredCount: 4)) { v in
                    AxisGridLine(stroke: StrokeStyle(lineWidth: 0.5)).foregroundStyle(Theme.hairline)
                    AxisValueLabel {
                        if let n = v.as(Double.self) {
                            Text(n.formatted(.number.notation(.compactName)) + (metric == .conversion ? "%" : "")).font(.footnote).foregroundStyle(Theme.secondary)
                        }
                    }
                }
            }
            .frame(height: 230)
        }
    }
}
