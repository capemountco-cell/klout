import Charts
import SwiftUI

struct LiveView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.scenePhase) private var scenePhase
    @State private var live: LiveSnapshot?
    @State private var error: String?

    private struct Key: Equatable { let site: UUID?; let active: Bool; let count: Int }

    var body: some View {
        NavigationStack {
            Group {
                if model.sites.isEmpty {
                    NoSitesView(title: "Nothing live yet", detail: "Add a website to watch visitors arrive in real time.")
                } else {
                    ScrollView {
                        VStack(alignment: .leading, spacing: 16) {
                            if let error { Notice(icon: "wifi.exclamationmark", text: error) }
                            if let live { content(live) } else if error == nil { ProgressView().frame(maxWidth: .infinity, minHeight: 300) }
                        }
                        .padding(16)
                    }
                    .refreshable { await load() }
                }
            }
            .background(Theme.background)
            .navigationTitle("Live")
            .toolbar { ToolbarItem(placement: .topBarTrailing) { ScopeMenu() } }
            .task(id: Key(site: model.siteID, active: scenePhase == .active, count: model.sites.count)) {
                guard scenePhase == .active else { return }
                while !Task.isCancelled {
                    await load()
                    try? await Task.sleep(for: .seconds(10))
                }
            }
        }
    }

    private func load() async {
        guard !model.selectedSites.isEmpty else { return }
        do {
            let fresh = try await Backend.shared.live(sites: model.selectedSites)
            guard !Task.isCancelled else { return }
            live = fresh
            error = nil
        } catch {
            if !Task.isCancelled { self.error = AppModel.text(error) }
        }
    }

    @ViewBuilder private func content(_ l: LiveSnapshot) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack(spacing: 8) {
                Circle().fill(l.activeVisitors > 0 ? Theme.accent : Theme.hairline).frame(width: 10, height: 10)
                Text("Right now").font(.subheadline.weight(.medium)).foregroundStyle(Theme.secondary)
            }
            Text(Format.count(l.activeVisitors))
                .font(.system(size: 56, weight: .semibold)).monospacedDigit().foregroundStyle(Theme.ink)
                .contentTransition(.numericText())
                .accessibilityIdentifier("liveVisitors")
            Text(l.activeVisitors == 1 ? "visitor in the last 5 minutes" : "visitors in the last 5 minutes")
                .font(.subheadline).foregroundStyle(Theme.secondary)
            minutes(l.series).padding(.top, 12)
        }
        .card()

        HStack {
            fact("Page views, 5 min", Format.count(l.views5))
            fact("Goals, 5 min", Format.count(l.goals5))
            fact("Sales, 30 min", l.purchaseCount == 0 ? "0" : Format.money(minor: Double(l.revenueMinor), currency: l.currency ?? model.currency, compact: true))
        }
        .card()

        list("Pages", l.pages.map { .init(id: $0.key, label: $0.key, value: $0.count) }, "No one is on your site right now.")
        list("From", l.referrers.map { .init(id: $0.key, label: $0.key == "(direct)" ? "Direct" : $0.key, value: $0.count) }, "No arrivals in the last 5 minutes.")

        VStack(alignment: .leading, spacing: 4) {
            SectionTitle("Latest activity").padding(.bottom, 4)
            if l.feed.isEmpty { Text("Quiet for the last 30 minutes.").font(.subheadline).foregroundStyle(Theme.secondary).padding(.vertical, 8) }
            ForEach(Array(l.feed.prefix(12).enumerated()), id: \.offset) { _, item in
                HStack {
                    Image(systemName: icon(item.type)).foregroundStyle(Theme.secondary).frame(width: 24)
                    Text(item.label).lineLimit(1).truncationMode(.middle)
                    Spacer()
                    Text(item.at, format: .dateTime.hour().minute()).monospacedDigit().foregroundStyle(Theme.secondary)
                }
                .font(.subheadline).frame(minHeight: 36)
            }
        }
        .card()
    }

    private func minutes(_ series: [LivePoint]) -> some View {
        let now = Date()
        return Chart(series, id: \.bucket) { p in
            BarMark(x: .value("Minute", p.bucket, unit: .minute), y: .value("Page views", p.views))
                .foregroundStyle(Theme.accent).cornerRadius(2)
        }
        .chartXScale(domain: now.addingTimeInterval(-30 * 60)...now.addingTimeInterval(60))
        .chartYScale(domain: 0...max(series.map(\.views).max() ?? 0, 4))
        .chartYAxis(.hidden)
        .chartXAxis {
            AxisMarks(preset: .aligned, values: .stride(by: .minute, count: 10)) { _ in
                AxisValueLabel(format: .dateTime.hour().minute()).foregroundStyle(Theme.secondary)
            }
        }
        .frame(height: 90)
        .accessibilityLabel("Page views per minute over the last 30 minutes")
    }

    private func list(_ title: String, _ rows: [BarList.Row], _ empty: String) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            SectionTitle(title)
            BarList(rows: rows, empty: empty)
        }
        .card()
    }

    private func fact(_ label: String, _ value: String) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(value).font(.headline).monospacedDigit().foregroundStyle(Theme.ink).lineLimit(1).minimumScaleFactor(0.7)
            Text(label).font(.caption).foregroundStyle(Theme.secondary).lineLimit(1).minimumScaleFactor(0.7)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
    }

    private func icon(_ type: String) -> String {
        switch type {
        case "pageview": "doc.text"
        case "error": "exclamationmark.triangle"
        case "vital": "speedometer"
        case "engagement": "clock"
        default: "bolt"
        }
    }
}
