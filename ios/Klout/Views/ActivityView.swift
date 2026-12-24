import SwiftUI

/// Everything that moved, newest first.
struct ActivityView: View {
    @Environment(AppModel.self) private var model
    @State private var settings = false

    var body: some View {
        NavigationStack {
            Screen(refresh: { await model.loadRankings() }) {
                Headline("Activity")
            } actions: {
                EmptyView()
            } content: {
                if model.alerts.isEmpty {
                    if model.rankingsLoaded {
                        Text("Nothing has moved yet. When a keyword goes up or down in Google, it shows up here.").font(.body).foregroundStyle(Theme.secondary)
                    } else if let error = model.rankingsError {
                        Notice(icon: "wifi.exclamationmark", text: error)
                    } else {
                        ProgressView().controlSize(.large).tint(.white).frame(maxWidth: .infinity, minHeight: 200)
                    }
                }
                ForEach(days, id: \.day) { d in
                    SectionTitle(title(d.day)).padding(.top, 4)
                    VStack(spacing: 0) {
                        ForEach(d.alerts) { a in
                            if a.id != d.alerts.first?.id { Hairline() }
                            AlertLink(alert: a) { AlertRow(alert: a) }.accessibilityIdentifier("alert")
                        }
                    }
                    .panel(padding: 0)
                }
                if !RankNotifier.isEnabled {
                    Button("Notify me about changes") { settings = true }.buttonStyle(PillButton(kind: .secondary)).padding(.top, 4)
                }
            }
            .navigationDestination(for: Route.self) { if case .keyword(let id) = $0 { KeywordView(id: id) } }
            .sheet(isPresented: $settings) { SettingsView() }
            .task { await model.loadRankings() }
            .onReceive(NotificationCenter.default.publisher(for: NotificationHandler.opened)) { _ in Task { await model.loadRankings() } }
        }
    }

    private var days: [(day: Date, alerts: [RankAlert])] {
        Dictionary(grouping: model.alerts) { Calendar.current.startOfDay(for: $0.createdAt) }
            .map { ($0.key, $0.value.sorted { $0.createdAt > $1.createdAt }) }.sorted { $0.day > $1.day }
    }

    private func title(_ day: Date) -> String {
        Calendar.current.isDateInToday(day) ? "Today" : Calendar.current.isDateInYesterday(day) ? "Yesterday" : day.formatted(.dateTime.weekday(.wide).day().month(.wide))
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

struct AlertRow: View {
    let alert: RankAlert
    var chevron = false
    var body: some View {
        let color = alert.isGood ? Theme.positive : Theme.negative
        HStack(spacing: 12) {
            Image(systemName: alert.isGood ? "arrow.up" : "arrow.down").font(.body.weight(.bold)).foregroundStyle(color)
                .frame(width: 36, height: 36).background(color.opacity(0.16), in: Circle())
            VStack(alignment: .leading, spacing: 4) {
                Text(alert.keyword.keyword).font(.body.weight(.semibold)).foregroundStyle(Theme.ink).lineLimit(1)
                Text(alert.message).font(.callout).foregroundStyle(Theme.ink)
                Text("\(alert.keyword.domain) · \(alert.createdAt.formatted(date: .omitted, time: .shortened))").font(.subheadline).foregroundStyle(Theme.secondary).lineLimit(1)
            }
            .multilineTextAlignment(.leading)
            Spacer(minLength: 0)
            if chevron { Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(Theme.secondary) }
        }
        .padding(16).frame(maxWidth: .infinity, minHeight: 72, alignment: .leading)
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
    }
}
