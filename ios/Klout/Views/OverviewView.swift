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
            Group {
                if model.sites.isEmpty {
                    NoSitesView(title: "Add your first website", detail: "Paste one line into your site and visitors, sources and revenue show up here.")
                } else {
                    ScrollView {
                        VStack(alignment: .leading, spacing: 16) {
                            Picker("Period", selection: $model.period) {
                                ForEach(Period.allCases) { Text($0.label).tag($0) }
                            }
                            .pickerStyle(.segmented)
                            if let error = model.overviewError { Notice(icon: "wifi.exclamationmark", text: error) }
                            if let o = model.overview {
                                content(o)
                            } else if model.overviewError == nil {
                                ProgressView().frame(maxWidth: .infinity, minHeight: 300)
                            }
                        }
                        .padding(16)
                    }
                    .refreshable { await model.loadSites(); await model.loadOverview() }
                }
            }
            .background(Theme.background)
            .navigationTitle("Overview")
            .toolbar { ToolbarItem(placement: .topBarTrailing) { ScopeMenu() } }
            .task(id: Scope(site: model.siteID, period: model.period, count: model.sites.count)) { await model.loadOverview() }
        }
    }

    @ViewBuilder private func content(_ o: Overview) -> some View {
        LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 1), count: 2), spacing: 1) {
            ForEach(Metric.allCases) { m in cell(m, o) }
        }
        .background(Theme.hairline)
        .clipShape(RoundedRectangle(cornerRadius: Theme.radius, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: Theme.radius, style: .continuous).strokeBorder(Theme.hairline, lineWidth: 0.5))

        VStack(alignment: .leading, spacing: 12) {
            SectionTitle(metric.label)
            TrendChart(points: o.points, metric: metric, currency: o.currency)
        }
        .card()

        HStack(alignment: .top) {
            fact("Bounce rate", Format.percent(o.totals.sessions > 0 ? Double(o.totals.bouncedSessions) / Double(o.totals.sessions) : 0))
            fact("Avg. visit", Format.duration(o.totals.avgDurationSeconds))
            fact("Orders", Format.count(o.current.purchases))
            fact("Goals", Format.count(o.totals.goalCompletions))
        }
        .card()

        VStack(alignment: .leading, spacing: 12) {
            HStack {
                Menu {
                    Picker("Breakdown", selection: $dimensionID) {
                        ForEach(Dimension.allCases) { Text($0.title).tag($0.rawValue) }
                    }
                } label: {
                    HStack(spacing: 4) {
                        Text(dimension.title).font(.headline)
                        Image(systemName: "chevron.up.chevron.down").font(.caption.weight(.semibold))
                    }
                    .frame(minHeight: 44)
                }
                Spacer()
                Text("Visitors").font(.subheadline).foregroundStyle(Theme.secondary)
            }
            BarList(rows: (o.breakdowns[dimension.rawValue] ?? []).map { .init(id: $0.key, label: dimension.label(for: $0.key), value: $0.visitors) },
                    empty: dimension == .goal ? "No goals reached yet. Add goals from a site's page." : "No visits in this period.")
        }
        .card()

        if o.mixedCurrency {
            Text("Revenue covers only your \(o.currency) sites. Pick one site to see another currency.")
                .font(.footnote).foregroundStyle(Theme.secondary)
        }
    }

    private func cell(_ m: Metric, _ o: Overview) -> some View {
        let selected = m == metric
        let change = o.current.change(m, from: o.previous)
        return Button { metricID = m.rawValue } label: {
            VStack(alignment: .leading, spacing: 4) {
                Text(m.label).font(.footnote.weight(.medium)).foregroundStyle(selected ? Theme.ink : Theme.secondary)
                Text(m.format(o.current.value(m), currency: o.currency, compact: true))
                    .font(.title2.weight(.semibold)).monospacedDigit().lineLimit(1).minimumScaleFactor(0.6)
                    .foregroundStyle(Theme.ink)
                Text(change.map { "\(Format.change($0)) vs. prior" } ?? " ")
                    .font(.caption).monospacedDigit().foregroundStyle(Theme.secondary)
            }
            .frame(maxWidth: .infinity, minHeight: 92, alignment: .leading)
            .padding(.horizontal, 16)
            .background(selected ? Theme.card : Theme.fill)
            .overlay(alignment: .top) { if selected { Rectangle().fill(Theme.accent).frame(height: 2) } }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(selected ? [.isButton, .isSelected] : .isButton)
        .accessibilityIdentifier("metric-\(m.rawValue)")
    }

    private func fact(_ label: String, _ value: String) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(value).font(.headline).monospacedDigit().foregroundStyle(Theme.ink).lineLimit(1).minimumScaleFactor(0.7)
            Text(label).font(.caption).foregroundStyle(Theme.secondary).lineLimit(1).minimumScaleFactor(0.8)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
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
            Text(picked.map { "\($0.date.formatted(Self.utcDay)): \(metric.format($0.value, currency: currency))" } ?? "By day")
                .font(.subheadline).monospacedDigit().foregroundStyle(Theme.secondary)
            Chart {
                ForEach(items) { i in
                    AreaMark(x: .value("Day", i.date), y: .value(metric.label, i.value / scale))
                        .foregroundStyle(Theme.accent.opacity(0.1))
                    LineMark(x: .value("Day", i.date), y: .value(metric.label, i.value / scale))
                        .foregroundStyle(Theme.accent)
                        .lineStyle(StrokeStyle(lineWidth: 2, lineCap: .round, lineJoin: .round))
                }
                if let picked {
                    RuleMark(x: .value("Day", picked.date)).foregroundStyle(Theme.hairline).lineStyle(StrokeStyle(lineWidth: 1))
                    PointMark(x: .value("Day", picked.date), y: .value(metric.label, picked.value / scale))
                        .foregroundStyle(Theme.accent).symbolSize(70)
                }
            }
            .chartYScale(domain: 0...max((items.map(\.value).max() ?? 0) / scale * 1.1, metric == .conversion ? 5 : 1))
            .chartXSelection(value: $selected)
            .chartXAxis {
                AxisMarks(preset: .aligned, values: .automatic(desiredCount: 4)) { _ in
                    AxisValueLabel(format: Self.utcDay).foregroundStyle(Theme.secondary)
                }
            }
            .chartYAxis {
                AxisMarks(values: .automatic(desiredCount: 4)) { v in
                    AxisGridLine(stroke: StrokeStyle(lineWidth: 0.5)).foregroundStyle(Theme.hairline)
                    AxisValueLabel {
                        if let n = v.as(Double.self) {
                            Text(n.formatted(.number.notation(.compactName)) + (metric == .conversion ? "%" : "")).foregroundStyle(Theme.secondary)
                        }
                    }
                }
            }
            .frame(height: 210)
        }
    }
}
