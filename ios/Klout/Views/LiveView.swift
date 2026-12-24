import Charts
import SwiftUI

struct LiveView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.scenePhase) private var scenePhase
    @State private var live: LiveSnapshot?
    @State private var error: String?
    @State private var beats = 0
    @State private var failure: FeedItem?
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    private struct Key: Equatable { let site: UUID?; let active: Bool; let count: Int }

    var body: some View {
        NavigationStack {
            Screen(refresh: { await load() }) {
                ScopeMenu()
            } content: {
                if let error { Notice(icon: "wifi.exclamationmark", text: error) }
                if let live { content(live) } else if error == nil {
                    ProgressView().controlSize(.large).tint(.white).frame(maxWidth: .infinity, minHeight: 320)
                }
            }
            .sheet(item: $failure) { ErrorSheet(item: $0) }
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
            withAnimation { live = fresh }
            beats += 1
            error = nil
        } catch {
            if !Task.isCancelled { self.error = AppModel.text(error) }
        }
    }

    @ViewBuilder private func content(_ l: LiveSnapshot) -> some View {
        VStack(spacing: 10) {
            HStack(spacing: 12) {
                ZStack {
                    // One ping each time fresh numbers arrive.
                    Circle().stroke(Theme.accent, lineWidth: 2)
                        .phaseAnimator([0, 1, 2], trigger: beats) { ring, phase in
                            ring.scaleEffect(phase == 2 && !reduceMotion ? 2.4 : 1).opacity(phase == 1 && !reduceMotion ? 0.8 : 0)
                        } animation: { $0 == 2 ? .easeOut(duration: 1) : .linear(duration: 0.05) }
                    Circle().fill(l.activeVisitors > 0 ? Theme.accent : Color.white.opacity(0.35))
                }
                .frame(width: 12, height: 12)
                Eyebrow("Right now")
            }
            Text(Format.count(l.activeVisitors))
                .font(.system(size: 120, weight: .semibold)).tracking(-4).monospacedDigit().foregroundStyle(Theme.ink)
                .lineLimit(1).minimumScaleFactor(0.4)
                .contentTransition(.numericText())
                .accessibilityIdentifier("liveVisitors")
            Text(l.activeVisitors == 1 ? "visitor in the last 5 minutes" : "visitors in the last 5 minutes")
                .font(.title3).foregroundStyle(Theme.secondary)
        }
        .frame(maxWidth: .infinity).padding(.vertical, 20)

        VStack(alignment: .leading, spacing: 14) {
            SectionTitle("Last 30 minutes")
            minutes(l.series)
        }
        .panel()

        LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 12), count: 2), spacing: 12) {
            Fact(label: "Page views, last 5 min", value: Format.count(l.views5))
            Fact(label: "Goals, last 5 min", value: Format.count(l.goals5))
        }
        Fact(label: "Sales, last 30 min", value: l.purchaseCount == 0 ? "0" : Format.money(minor: Double(l.revenueMinor), currency: l.currency ?? model.currency, compact: true))

        list("On these pages", l.pages.map { .init(id: $0.key, label: $0.key, value: $0.count) }, "No one is on your site right now.") { row in Task { await model.open(path: row.id) } }
        list("Came from", l.referrers.map { .init(id: $0.key, label: $0.key == "(direct)" ? "Direct" : $0.key, value: $0.count) }, "No arrivals in the last 5 minutes.")

        VStack(alignment: .leading, spacing: 6) {
            SectionTitle("Latest activity").padding(.bottom, 4)
            let feed = l.feed.filter(\.isActivity)
            if feed.isEmpty { Text("Quiet for the last 30 minutes.").font(.callout).foregroundStyle(Theme.secondary).padding(.vertical, 8) }
            ForEach(Array(feed.prefix(12).enumerated()), id: \.offset) { _, item in
                Button { if item.type == "error" { failure = item } else if let path = item.path { Task { await model.open(path: path, site: item.siteId) } } } label: {
                  HStack(spacing: 14) {
                    Image(systemName: icon(item.type)).foregroundStyle(Theme.accent).frame(width: 28)
                    Text(item.text).lineLimit(1).truncationMode(.middle).foregroundStyle(Theme.ink)
                    Spacer(minLength: 8)
                    Text(item.at, format: .dateTime.hour().minute()).font(.callout).monospacedDigit().foregroundStyle(Theme.secondary)
                    Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(Theme.secondary)
                  }
                  .font(.body).frame(minHeight: 48)
                  .contentShape(Rectangle())
                  .accessibilityElement(children: .combine)
                }
                .buttonStyle(PressableCard())
                .accessibilityIdentifier("activity")
            }
        }
        .panel()
    }

    private func minutes(_ series: [LivePoint]) -> some View {
        let now = Date()
        return Chart(series, id: \.bucket) { p in
            BarMark(x: .value("Minute", p.bucket, unit: .minute), y: .value("Page views", p.views))
                .foregroundStyle(Theme.accent).cornerRadius(3)
        }
        .chartXScale(domain: now.addingTimeInterval(-30 * 60)...now.addingTimeInterval(60))
        .chartYScale(domain: 0...max(series.map(\.views).max() ?? 0, 4))
        .chartYAxis(.hidden)
        .chartXAxis {
            AxisMarks(preset: .aligned, values: .stride(by: .minute, count: 10)) { _ in
                AxisValueLabel(format: .dateTime.hour().minute()).font(.footnote).foregroundStyle(Theme.secondary)
            }
        }
        .frame(height: 120)
        .accessibilityLabel("Page views per minute over the last 30 minutes")
    }

    private func list(_ title: String, _ rows: [BarList.Row], _ empty: String, open: ((BarList.Row) -> Void)? = nil) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            SectionTitle(title)
            BarList(rows: rows, empty: empty, open: open)
        }
        .panel(padding: 18)
    }

    private func icon(_ type: String) -> String {
        switch type {
        case "pageview": "doc.text"
        case "error": "exclamationmark.triangle"
        case "identify": "person.crop.circle"
        default: "bolt"
        }
    }
}

extension FeedItem: Identifiable { var id: String { "\(at.timeIntervalSince1970)\(label)" } }

/// An error one of your visitors ran into, in full.
private struct ErrorSheet: View {
    let item: FeedItem
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        FormSheet(eyebrow: "Error on your site", title: "Something broke for a visitor", detail: item.at.formatted(date: .abbreviated, time: .shortened),
                  action: "Open the page", enabled: item.path != nil, busy: false, submit: open) {
            VStack(alignment: .leading, spacing: 12) {
                CodeBlock(text: item.detail ?? item.label)
            }
            if let path = item.path { LabeledRow(label: "Page", value: path).padding(.horizontal, 20).panel(padding: 0) }
        }
    }

    private func open() {
        guard let path = item.path else { return }
        dismiss()
        Task {
            // Two sheets can't change places in one step.
            try? await Task.sleep(for: .milliseconds(600))
            await model.open(path: path, site: item.siteId)
        }
    }
}
