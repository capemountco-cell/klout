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
        VStack(alignment: .leading, spacing: 10) {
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
        HStack(alignment: .firstTextBaseline, spacing: 8) {
            Text(Format.count(l.activeVisitors)).font(.title2.weight(.medium)).monospacedDigit().foregroundStyle(Theme.ink)
                .contentTransition(.numericText()).accessibilityIdentifier("liveVisitors")
            Text(l.activeVisitors == 1 ? "visitor in the last 5 minutes" : "visitors in the last 5 minutes").font(.subheadline).foregroundStyle(Theme.secondary).oneLine()
            Spacer(minLength: 0)
            ZStack {
                // One ping each time fresh numbers arrive.
                Circle().stroke(Theme.positive, lineWidth: 1.5)
                    .phaseAnimator([0, 1, 2], trigger: beats) { ring, phase in
                        ring.scaleEffect(phase == 2 && !reduceMotion ? 2.4 : 1).opacity(phase == 1 && !reduceMotion ? 0.8 : 0)
                    } animation: { $0 == 2 ? .easeOut(duration: 1) : .linear(duration: 0.05) }
                Circle().fill(l.activeVisitors > 0 ? Theme.positive : Theme.empty)
            }
            .frame(width: 8, height: 8).accessibilityHidden(true)
        }
    }

    @ViewBuilder private func content(_ l: LiveSnapshot) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            VStack(alignment: .leading, spacing: 12) {
                title(l)
                minutes(l.series)
            }
            .padding(14)
            CardFooter {
                Text("5 min: \(Format.count(l.views5)) views, \(Format.count(l.goals5)) \(l.goals5 == 1 ? "goal" : "goals")").oneLine()
                Spacer(minLength: 8)
                Text("30 min: \(l.purchaseCount == 0 ? "no sales" : Format.money(minor: Double(l.revenueMinor), currency: l.currency ?? model.currency, compact: true) + " in sales")").oneLine()
            }
        }
        .panel(padding: 0)

        list("Pages open now", l.pages.map { .init(id: $0.key, label: $0.key, value: $0.count) }, "No one is on your site right now.",
             icon: { _ in ("doc.fill", Theme.secondary) }) { row in Task { await model.open(path: row.id) } }
        list("Came from", l.referrers.map { .init(id: $0.key, label: $0.key == "(direct)" ? "Direct" : $0.key, value: $0.count) }, "No arrivals in the last 5 minutes.", icon: BarList.source)

        VStack(alignment: .leading, spacing: 0) {
            CardHeader(title: "Latest")
            let feed = l.feed.filter(\.isActivity)
            VStack(spacing: 0) {
                if feed.isEmpty { Text("Quiet for the last 30 minutes.").quiet().cardRow() }
                ForEach(Array(feed.prefix(12).enumerated()), id: \.offset) { _, item in
                    Button { if item.type == "error" { failure = item } else if let path = item.path { Task { await model.open(path: path, site: item.siteId) } } } label: {
                        HStack(spacing: 10) {
                            Tile(icon: icon(item.type), color: item.type == "error" ? Theme.negative : item.type == "pageview" || item.type == "identify" ? Theme.secondary : Theme.positive)
                            Text(item.text).font(.subheadline.weight(.medium)).lineLimit(1).truncationMode(.middle).foregroundStyle(Theme.ink)
                            Spacer(minLength: 8)
                            Text(item.at, format: .dateTime.hour().minute()).quiet().monospacedDigit()
                        }
                        .cardRow()
                        .accessibilityElement(children: .combine)
                    }
                    .buttonStyle(RowStyle())
                    .accessibilityIdentifier("activity")
                }
            }
            .padding(.vertical, 4)
        }
        .panel(padding: 0)
    }

    private func minutes(_ series: [LivePoint]) -> some View {
        let views = Columns.minutes(series, now: Date())
        return VStack(spacing: 6) {
            Sparkline(values: views.map(Double.init), color: Theme.positive).frame(height: 56)
            HStack {
                Text("30 min ago")
                Spacer()
                Text("Now")
            }
            .font(.caption).foregroundStyle(Theme.secondary)
        }
        .accessibilityElement()
        .accessibilityLabel("Pages opened each minute over the last 30 minutes, \(views.reduce(0, +)) in all")
    }

    private func list(_ title: String, _ rows: [BarList.Row], _ empty: String, icon: @escaping (BarList.Row) -> (name: String, color: Color), open: ((BarList.Row) -> Void)? = nil) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            CardHeader(title: title)
            BarList(rows: rows, empty: empty, icon: icon, open: open).padding(.vertical, 4)
        }
        .panel(padding: 0)
    }

    private func icon(_ type: String) -> String {
        switch type {
        case "pageview": "doc.fill"
        case "error": "exclamationmark.triangle.fill"
        case "identify": "person.fill"
        default: "flag.fill"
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
        FormSheet(title: "Error on your site", leave: "Close", action: "Open page", enabled: item.path != nil, busy: false, submit: open) {
            VStack(alignment: .leading, spacing: 0) {
                CodeBlock(text: item.detail ?? item.label).padding(14)
                CardFooter {
                    Text(item.path ?? "").lineLimit(1).truncationMode(.middle)
                    Spacer(minLength: 8)
                    Text(item.at.formatted(date: .abbreviated, time: .shortened))
                }
            }
            .panel(padding: 0)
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
