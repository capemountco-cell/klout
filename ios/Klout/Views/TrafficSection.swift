import SwiftUI

/// Visitors, sales and where they come from, for the site that's open.
struct TrafficSection: View {
    @Environment(AppModel.self) private var model
    @AppStorage("metric") private var metricID = Metric.visitors.rawValue
    @State private var following = false
    @Environment(\.dynamicTypeSize) private var typeSize
    @AppStorage("dimension") private var dimensionID = Dimension.source.rawValue

    private var metric: Metric { Metric(rawValue: metricID) ?? .visitors }
    private var dimension: Dimension { Dimension(rawValue: dimensionID) ?? .source }
    private struct Scope: Equatable { let site: UUID?; let period: Period }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            if let error = model.overviewError { Notice(icon: "wifi.exclamationmark", text: error) }
            if let o = model.overview {
                content(o)
            } else if model.overviewError == nil {
                ProgressView().controlSize(.large).tint(.white).frame(maxWidth: .infinity, minHeight: 320)
            }
        }
        .task(id: Scope(site: model.siteID, period: model.period)) {
            while !Task.isCancelled {
                await model.loadOverview()
                try? await Task.sleep(for: .seconds(60))
            }
        }
        .sheet(isPresented: $following) { FollowSheet(siteID: model.siteID) }
    }

    @ViewBuilder private func content(_ o: Overview) -> some View {
        TrendCard(overview: o, metric: metric, mentions: model.mentionDays) { metrics(o) }
            .id("\(model.siteID?.uuidString ?? "all")-\(o.points.first?.day ?? "")-\(o.points.count)")
        if model.termsLoaded { follow }
        InsightsSection()
        breakdown(o)
        if let days = model.insightDays?.first(where: { $0.siteId == model.siteID })?.days { VisitorsByDay(days: days).id(model.siteID) }
    }

    // MARK: The six figures

    /// All of them at once. Tapping one puts it in the chart.
    private func metrics(_ o: Overview) -> some View {
        let columns = typeSize.isAccessibilitySize ? 1 : 3
        return VStack(spacing: 2) {
            ForEach(Array(stride(from: 0, to: Self.order.count, by: columns)), id: \.self) { start in
                HStack(spacing: 2) { ForEach(Self.order[start..<start + columns]) { cell($0, o) } }
            }
        }
        .padding(4)
        .sensoryFeedback(.selection, trigger: metricID)
    }

    private static let order: [Metric] = [.visitors, .revenue, .conversion, .pageviews, .rpv, .aov]

    private func cell(_ m: Metric, _ o: Overview) -> some View {
        let on = m == metric
        return Button { withAnimation(.snappy) { metricID = m.rawValue } } label: {
            VStack(alignment: .leading, spacing: 1) {
                Text(m.short).quiet().oneLine()
                HStack(alignment: .firstTextBaseline, spacing: 4) {
                    Text(m.format(o.current.value(m), currency: o.currency, compact: true))
                        .font(.body.weight(.medium)).monospacedDigit().foregroundStyle(Theme.ink).oneLine().layoutPriority(1)
                    Delta(change: o.current.change(m, from: o.previous)).oneLine()
                }
            }
            .padding(.horizontal, 9).padding(.vertical, 8)
            .frame(maxWidth: .infinity, minHeight: 58, alignment: .leading)
            .background(on ? Theme.picked.opacity(0.8) : .clear, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
            .contentShape(Rectangle())
        }
        .buttonStyle(PressableCard())
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(on ? [.isButton, .isSelected] : .isButton)
        .accessibilityIdentifier("metric-\(m.rawValue)")
    }

    // MARK: Where from

    private func breakdown(_ o: Overview) -> some View {
        let picked = Binding(get: { dimension }, set: { dimensionID = $0.rawValue })
        return VStack(spacing: 0) {
            Segments(options: Dimension.allCases.map { .init(value: $0, label: $0.title) }, selection: picked, bare: true).padding(.horizontal, 4)
            Hairline()
            BarList(rows: (o.breakdowns[dimension.rawValue] ?? []).map { .init(id: $0.key, label: dimension.label(for: $0.key), value: $0.visitors) },
                    empty: dimension == .goal ? "No goals reached yet. Add goals under Edit." : "No visits in this period.",
                    icon: { row in icon(row) },
                    open: dimension == .page ? { row in Task { await model.open(path: row.id) } } : nil)
                .padding(.vertical, 4)
            CardFooter {
                let layout = typeSize.isAccessibilitySize ? AnyLayout(VStackLayout(alignment: .leading, spacing: 4)) : AnyLayout(HStackLayout(spacing: 0))
                layout {
                    Text("Bounce \((o.totals.sessions > 0 ? Double(o.totals.bouncedSessions) / Double(o.totals.sessions) : 0).formatted(.percent.precision(.fractionLength(0))))")
                    Spacer(minLength: 6)
                    Text("Visit \(Format.duration(o.totals.avgDurationSeconds))")
                    Spacer(minLength: 6)
                    Text("\(Format.count(o.current.purchases)) \(o.current.purchases == 1 ? "order" : "orders")")
                    Spacer(minLength: 6)
                    Text("\(Format.count(o.totals.goalCompletions)) \(o.totals.goalCompletions == 1 ? "goal" : "goals")")
                }
                .oneLine()
            }
        }
        .panel(padding: 0)
    }

    private func icon(_ row: BarList.Row) -> (name: String, color: Color) {
        switch dimension {
        case .source: BarList.source(row)
        case .page: ("doc.fill", Theme.secondary)
        case .country: ("mappin", Theme.secondary)
        case .device: (row.id == "desktop" ? "desktopcomputer" : row.id == "tablet" ? "ipad" : "iphone", Theme.secondary)
        case .goal: ("flag.fill", Theme.positive)
        }
    }

    // MARK: Posts

    /// Offers X tracking until there is a phrase, then says if it isn't working.
    @ViewBuilder private var follow: some View {
        let terms = model.visibleTerms
        if terms.isEmpty {
            Button { following = true } label: {
                HStack(spacing: 10) {
                    Tile(icon: "bubble.left.fill", color: Theme.people)
                    VStack(alignment: .leading, spacing: 1) {
                        Text("Follow a phrase on X").font(.subheadline.weight(.medium)).foregroundStyle(Theme.ink)
                        Text("See who posts about you, on the chart").quiet()
                    }
                    Spacer(minLength: 8)
                    Image(systemName: "plus").font(.footnote.weight(.semibold)).foregroundStyle(Theme.secondary)
                }
                .cardRow(minHeight: 58)
            }
            .buttonStyle(RowStyle())
            .accessibilityLabel("Follow a phrase on X")
            .panel(padding: 0)
        } else if terms.contains(where: { model.searching.contains($0.id) }) {
            HStack(spacing: 12) {
                ProgressView().tint(.white)
                Text("Looking for posts on X…").font(.subheadline).foregroundStyle(Theme.ink)
            }
            .panel()
        } else if let e = terms.compactMap(\.lastError).first {
            Notice(icon: "exclamationmark.triangle.fill", text: "Couldn't search X: \(e). Klout keeps trying every hour.")
        }
    }
}
