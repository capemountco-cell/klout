import SwiftUI

/// Who is on the site right now.
struct LiveSection: View {
    @Environment(AppModel.self) private var model
    @Environment(\.scenePhase) private var scenePhase
    @State private var live: LiveSnapshot?
    @State private var error: String?
    @State private var beats = 0
    @State private var failure: FeedItem?
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    private struct Key: Equatable { let site: UUID?; let active: Bool }

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            if let error { Notice(icon: "wifi.exclamationmark", text: error) }
            if let live { content(live) } else if error == nil {
                ProgressView().controlSize(.large).tint(.white).frame(maxWidth: .infinity, minHeight: 320)
            }
        }
        .sheet(item: $failure) { ErrorSheet(item: $0) }
        .task(id: Key(site: model.siteID, active: scenePhase == .active)) {
            guard scenePhase == .active else { return }
            while !Task.isCancelled {
                await load()
                try? await Task.sleep(for: .seconds(10))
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

    private func title(_ l: LiveSnapshot) -> some View {
        HStack(spacing: 10) {
            ZStack {
                // One ping each time fresh numbers arrive.
                Circle().stroke(Theme.accent, lineWidth: 2)
                    .phaseAnimator([0, 1, 2], trigger: beats) { ring, phase in
                        ring.scaleEffect(phase == 2 && !reduceMotion ? 2.4 : 1).opacity(phase == 1 && !reduceMotion ? 0.8 : 0)
                    } animation: { $0 == 2 ? .easeOut(duration: 1) : .linear(duration: 0.05) }
                Circle().fill(l.activeVisitors > 0 ? Theme.accent : Color.white.opacity(0.35))
            }
            .frame(width: 12, height: 12)
            HStack(spacing: 6) {
                Text(Format.count(l.activeVisitors)).monospacedDigit().contentTransition(.numericText()).accessibilityIdentifier("liveVisitors")
                Text(l.activeVisitors == 1 ? "visitor right now" : "visitors right now")
            }
            .font(.title2.weight(.semibold)).tracking(-0.3).foregroundStyle(Theme.ink).oneLine()
        }
    }

    @ViewBuilder private func content(_ l: LiveSnapshot) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            title(l)
            Text("Seen in the last 5 minutes").font(.callout).foregroundStyle(Theme.secondary)
        }

        VStack(alignment: .leading, spacing: 14) {
            SectionTitle("Last 30 minutes")
            minutes(l.series)
        }
        .panel()

        LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 12), count: 2), spacing: 12) {
            Fact(label: "Page views, 5 min", value: Format.count(l.views5))
            Fact(label: "Goals, 5 min", value: Format.count(l.goals5))
        }
        Fact(label: "Sales, 30 min", value: l.purchaseCount == 0 ? "0" : Format.money(minor: Double(l.revenueMinor), currency: l.currency ?? model.currency, compact: true))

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
        let views = Columns.minutes(series, now: Date())
        return VStack(spacing: 8) {
            Canvas { context, size in
                let most = Double(max(views.max() ?? 0, 4))
                for (i, v) in views.enumerated() {
                    let b = ColumnDrawing.bar(i, of: views.count, in: size.width)
                    let h = Columns.height(Double(v), of: most, room: size.height, least: 4)
                    context.fill(ColumnDrawing.column(b.x, size.height - max(h, 3), b.width, max(h, 3)),
                                 with: .color(v == 0 ? ColumnDrawing.faint : i == views.count - 1 ? .white : Theme.people))
                }
            }
            .frame(height: 110)
            HStack {
                Text("30 minutes ago")
                Spacer()
                Text("Now")
            }
            .font(.footnote).foregroundStyle(Theme.secondary)
        }
        .accessibilityElement()
        .accessibilityLabel("Pages opened each minute over the last 30 minutes, \(views.reduce(0, +)) in all")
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
        FormSheet(title: "Error on your site", detail: item.at.formatted(date: .abbreviated, time: .shortened),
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
