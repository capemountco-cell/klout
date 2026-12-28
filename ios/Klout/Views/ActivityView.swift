import SwiftUI

/// Everything that moved, newest first, along a line.
struct ActivityView: View {
    @Environment(AppModel.self) private var model
    @State private var settings = false
    @State private var show = Show.all
    @State private var path: [Route] = []

    private enum Show: String, CaseIterable { case all = "All", up = "Up", down = "Down" }

    var body: some View {
        NavigationStack(path: $path) {
            Screen(name: "Activity", refresh: { await model.loadRankings() }) {
                Headline("Activity")
            } actions: {
                IconButton(icon: "slider.horizontal.3", label: "Settings") { settings = true }
            } content: {
                status
                VStack(spacing: 0) {
                    CardHeader(title: "Ranking changes") {
                        Menu {
                            Picker("Show", selection: $show) { ForEach(Show.allCases, id: \.self) { Text($0.rawValue).tag($0) } }
                        } label: { MenuLabel(show.rawValue) }
                            .accessibilityLabel("Show \(show.rawValue.lowercased())")
                    }
                    timeline
                }
                .panel(padding: 0)
            }
            .navigationDestination(for: Route.self) { if case .keyword(let id) = $0 { KeywordView(id: id) } }
            .sheet(isPresented: $settings) { SettingsView() }
            .task { await model.loadCheckSettings() }
            .onChange(of: model.homeTaps[AppTab.activity.rawValue]) { _, _ in path = [] }
            .task { await model.loadRankings() }
            .onReceive(NotificationCenter.default.publisher(for: NotificationHandler.opened)) { _ in Task { await model.loadRankings() } }
        }
    }

    @ViewBuilder private var timeline: some View {
        let alerts = model.alerts.sorted { $0.createdAt > $1.createdAt }.filter { show == .all || $0.isGood == (show == .up) }
        if alerts.isEmpty {
            if model.rankingsLoaded {
                Text(show == .all ? "Nothing has moved yet. When a keyword goes up or down in Google, it shows up here." : "Nothing here yet.").quiet().padding(14)
                    .frame(maxWidth: .infinity, alignment: .leading)
            } else if let error = model.rankingsError {
                Text(error).quiet().cardRow()
            } else {
                ProgressView().tint(.white).frame(maxWidth: .infinity, minHeight: 120)
            }
        } else {
            LazyVStack(spacing: 0) {
                ForEach(Array(alerts.enumerated()), id: \.element.id) { i, a in
                    // Each day is named once, beside its first change.
                    let first = i == 0 || !Calendar.current.isDate(a.createdAt, inSameDayAs: alerts[i - 1].createdAt)
                    AlertLink(alert: a) { TimelineRow(alert: a, day: first ? Self.day(a.createdAt) : nil, last: i == alerts.count - 1) }
                        .accessibilityIdentifier("alert")
                }
            }
            .padding(.top, 10).padding(.bottom, 4)
        }
    }

    /// What the switches in Settings are set to. Opens them.
    private var status: some View {
        let auto = model.autoCheck ?? true, icon = auto ? "clock.arrow.circlepath" : "pause.fill"
        return Button { settings = true } label: {
            HStack(spacing: 10) {
                Tile(icon: icon, color: auto && model.notifying ? Theme.people : Theme.warning)
                VStack(alignment: .leading, spacing: 1) {
                    Text(auto ? "Checked every 24 hours" : "Automatic checks are off").font(.subheadline.weight(.medium)).foregroundStyle(Theme.ink)
                    Text(model.notifying ? "Notifications on" : "Notifications off").quiet()
                }
                Spacer(minLength: 8)
                Image(systemName: "chevron.right").font(.caption.weight(.semibold)).foregroundStyle(Theme.secondary)
            }
            .cardRow(minHeight: 56)
            .accessibilityElement(children: .combine)
        }
        .buttonStyle(RowStyle())
        .accessibilityIdentifier("checkStatus")
        .panel(padding: 0)
    }

    private static func day(_ d: Date) -> String {
        Calendar.current.isDateInToday(d) ? "Today" : Calendar.current.isDateInYesterday(d) ? "Yesterday" : d.formatted(.dateTime.day().month(.abbreviated))
    }
}

/// Opens the keyword a change is about, if it's still tracked.
struct AlertLink<Label: View>: View {
    let alert: RankAlert
    @ViewBuilder let label: Label
    @Environment(AppModel.self) private var model
    var body: some View {
        if let k = model.keywords.first(where: { $0.keyword == alert.keyword.keyword && $0.domain == alert.keyword.domain }) {
            NavigationLink(value: Route.keyword(k.id)) { label }.buttonStyle(PressableCard())
        } else { label }
    }
}

extension RankAlert {
    /// Where it is now.
    var place: String { toPosition.map { "#\($0)" } ?? "\(Config.rankDepth)+" }
    /// Follows the keyword's name.
    var short: String {
        guard let from = fromPosition else { return "entered the top \(Config.rankDepth)" }
        return toPosition == nil ? "left the top \(Config.rankDepth)" : "moved \(isGood ? "up" : "down") from #\(from)"
    }
}

private struct TimelineRow: View {
    let alert: RankAlert
    let day: String?
    let last: Bool

    var body: some View {
        let color = alert.isGood ? Theme.positive : Theme.negative
        HStack(alignment: .top, spacing: 9) {
            Text(day ?? "").font(.caption).foregroundStyle(Theme.secondary).oneLine().frame(width: 56, alignment: .leading).padding(.top, 7)
            Image(systemName: alert.isGood ? "arrow.up" : "arrow.down").font(.system(size: 12, weight: .bold)).foregroundStyle(color)
                .frame(width: 28, height: 28).background(color.opacity(0.17), in: Circle())
                .accessibilityLabel(alert.isGood ? "Up" : "Down")
            VStack(alignment: .leading, spacing: 1) {
                Text(alert.keyword.keyword).font(.subheadline.weight(.medium)).foregroundStyle(Theme.ink).lineLimit(1)
                Text("\(alert.createdAt.formatted(date: .omitted, time: .shortened)) · \(alert.fromPosition.map { "was #\($0)" } ?? "new")").quiet().monospacedDigit()
                Text(alert.keyword.domain).quiet().lineLimit(1).truncationMode(.middle)
            }
            .multilineTextAlignment(.leading)
            .padding(.top, 3).padding(.bottom, 12)
            Spacer(minLength: 4)
            Chip(alert.place).padding(.top, 3)
        }
        .padding(.horizontal, 14).frame(maxWidth: .infinity, minHeight: 58, alignment: .topLeading)
        // The line down to the next change.
        .background(alignment: .topLeading) {
            if !last { Rectangle().fill(Theme.empty).frame(width: 1).padding(.top, 32).padding(.bottom, 4).padding(.leading, 14 + 56 + 9 + 13.5) }
        }
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
    }
}
