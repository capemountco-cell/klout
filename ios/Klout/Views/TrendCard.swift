import SwiftUI

/// The figures, the chart they fill, and the picked day's posts.
/// Choosing a number changes only the half it belongs to.
struct TrendCard<Metrics: View>: View {
    let overview: Overview
    let metric: Metric
    let mentions: [MentionDay]
    @ViewBuilder let metrics: Metrics
    @State private var picked: Int?
    @Environment(\.accessibilityReduceMotion) private var still

    private var days: [String] { overview.points.map(\.day) }
    private var index: Int { min(picked ?? days.count - 1, days.count - 1) }
    /// The picked hour's day, or the picked day itself.
    private var day: String { String(days[index].prefix(10)) }
    private var hourly: Bool { days.first.map(Period.isHour) ?? false }
    private var unit: String { hourly ? "hour" : "day" }
    private var people: Metric { metric.isMoney ? .visitors : metric }
    private var money: Metric? {
        metric.isMoney ? metric : overview.points.contains { $0.revenueMinor > 0 } ? .revenue : nil
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            VStack(alignment: .leading, spacing: 0) {
                metrics
                Hairline()
                if days.isEmpty {
                    Text("No data for this period yet.").quiet().cardRow()
                } else {
                    dayLine
                    chart.padding(.horizontal, 14).padding(.bottom, 12)
                }
            }
            .panel(padding: 0)
            if !days.isEmpty, let posts = mentions.first(where: { $0.day == day })?.count, posts > 0 {
                PostsCard(day: day, isToday: day == Period.day(Date()), count: posts)
            }
        }
        .sensoryFeedback(.selection, trigger: picked)
    }

    private var chart: some View {
        DayLines(people: series(people), money: money.map(series), days: days, markers: ChartDays.markers(mentions, in: days), index: index, pick: pick)
            .accessibilityElement()
            .accessibilityLabel(money.map { "\(people.label) and \($0.label.lowercased()) by \(unit)" } ?? "\(people.label) by \(unit)")
            .accessibilityValue("\(DayName.long(days[index])): \(value(people)) \(people.label.lowercased())" + (money.map { ", \(value($0)) \($0.label.lowercased())" } ?? ""))
            .accessibilityAdjustableAction { pick(index + ($0 == .increment ? 1 : -1), exact: true) }
            .accessibilityIdentifier("chart")
    }

    /// The picked day's numbers. They name the colours too, so there's no other legend.
    private var dayLine: some View {
        HStack(spacing: 14) {
            figure(people)
            if let money { figure(money) }
            Spacer(minLength: 0)
            HStack(spacing: 0) {
                ArrowButton(icon: "chevron.left", label: "Previous \(unit)") { picked = index - 1 }.disabled(index == 0)
                Text(DayName.short(days[index], last: index == days.count - 1))
                    .font(.subheadline.weight(.medium)).foregroundStyle(Theme.ink).oneLine().frame(minWidth: 52)
                    .accessibilityLabel(DayName.long(days[index]))
                    .accessibilityIdentifier("pickedDay")
                ArrowButton(icon: "chevron.right", label: "Next \(unit)") { picked = index + 1 }.disabled(index == days.count - 1)
            }
            .layoutPriority(1)
        }
        .padding(.leading, 14).padding(.trailing, 2).frame(minHeight: 48)
    }

    private func figure(_ m: Metric) -> some View {
        HStack(spacing: 6) {
            RoundedRectangle(cornerRadius: 2.5).fill(m.color).frame(width: 8, height: 8)
            Text(value(m)).font(.subheadline.weight(.medium)).monospacedDigit().foregroundStyle(Theme.ink).oneLine()
                .contentTransition(.numericText()).animation(still ? nil : .snappy(duration: 0.25), value: value(m))
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(value(m)) \(m.label.lowercased())")
    }

    /// `exact` while sliding; a tap prefers a day with posts close to the finger.
    private func pick(_ i: Int, exact: Bool) {
        let i = max(0, min(i, days.count - 1))
        picked = exact ? i : ChartDays.snap(i, to: ChartDays.markers(mentions, in: days), in: days)
    }

    private func values(_ m: Metric) -> [Double] { overview.points.map { Summary(point: $0).value(m) } }
    private func series(_ m: Metric) -> DaySeries {
        DaySeries(values: values(m), color: m.color, whole: m != .conversion) { m.isMoney ? Format.axis(minor: $0, currency: overview.currency) : m.format($0, currency: overview.currency) }
    }
    private func value(_ m: Metric) -> String { m.format(Summary(point: overview.points[index]).value(m), currency: overview.currency, compact: true) }
}

extension Metric {
    var isMoney: Bool { self == .revenue || self == .rpv || self == .aov }
    var color: Color { isMoney ? Theme.money : Theme.people }
    /// Where there's little room.
    var short: String { self == .rpv ? "Per visitor" : label }
}

enum DayName {
    /// "Today", "Now", "24 Dec" or "2 PM". `last` is the newest one there is.
    static func short(_ day: String, last: Bool, week: Bool = false) -> String {
        guard let date = Period.date(day) else { return "" }
        if Period.isHour(day) { return last && day == Period.hour(Date()) ? "Now" : date.formatted(.dateTime.hour()) }
        return last ? "Today" : date.formatted(week ? Date.FormatStyle.dateTime.weekday(.abbreviated) : DayLines.date)
    }

    static func long(_ day: String) -> String {
        let s = Date.FormatStyle.dateTime.weekday(.wide).day().month(.wide)
        return Period.date(day)?.formatted(Period.isHour(day) ? s.hour() : s) ?? day
    }
}

struct Avatar: View {
    let url: String?
    let letter: String
    let size: CGFloat
    var body: some View {
        AsyncImage(url: url.flatMap(URL.init)) { $0.resizable().scaledToFill() } placeholder: {
            ZStack {
                Theme.empty
                Text(letter).font(.system(size: size * 0.42, weight: .semibold)).foregroundStyle(Theme.ink)
            }
        }
        .frame(width: size, height: size)
        .clipShape(Circle())
        .overlay(Circle().strokeBorder(size < 30 ? Theme.solid : Theme.controlEdge, lineWidth: size < 30 ? 1.5 : 1))
        .accessibilityHidden(true)
    }
}

/// What people posted on the picked day.
private struct PostsCard: View {
    let day: String
    let isToday: Bool
    let count: Int
    @Environment(AppModel.self) private var model
    @State private var list: [Mention] = []
    @State private var error: String?
    private struct Key: Equatable { let day: String; let count: Int }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            CardHeader(title: "Posts on X", count: count) {
                if list.count > 3 {
                    NavigationLink { PostsView(title: DayName.long(day), posts: list) } label: { HeaderLink("View all") }.buttonStyle(PressableCard())
                } else {
                    Text(isToday ? "Today" : Period.date(day)?.formatted(DayLines.date) ?? "").quiet()
                }
            }
            if let error { Text(error).quiet().cardRow() }
            if list.isEmpty, error == nil { ProgressView().tint(.white).frame(maxWidth: .infinity, minHeight: 72) }
            ForEach(list.prefix(3)) { p in
                if p.id != list.first?.id { Hairline() }
                PostRow(post: p, lines: 3)
            }
        }
        .panel(padding: 0)
        .task(id: Key(day: day, count: count)) {
            (list, error) = ([], nil)
            // Sliding across days shouldn't ask the server for every one.
            try? await Task.sleep(for: .milliseconds(250))
            guard !Task.isCancelled else { return }
            do { list = try await model.posts(day: day) } catch {
                if !Task.isCancelled { self.error = AppModel.text(error) }
            }
        }
    }
}

/// Opens the post on X; the whole row is the button.
struct PostRow: View {
    let post: Mention
    var lines: Int?
    var body: some View {
        Link(destination: post.link) {
            HStack(alignment: .top, spacing: 11) {
                Avatar(url: post.avatar, letter: String(post.name.prefix(1)).uppercased(), size: 34)
                VStack(alignment: .leading, spacing: 2) {
                    HStack(alignment: .firstTextBaseline, spacing: 7) {
                        Text(post.name).font(.subheadline.weight(.medium)).foregroundStyle(Theme.ink)
                        Text(post.postedAt.formatted(.dateTime.hour().minute())).quiet().layoutPriority(1)
                    }
                    .lineLimit(1)
                    Text(post.body).font(.subheadline).foregroundStyle(Theme.ink.opacity(0.85)).lineLimit(lines).multilineTextAlignment(.leading)
                    Text("\(Format.count(post.views)) views · \(Format.count(post.likes)) likes").quiet().monospacedDigit()
                }
                Spacer(minLength: 0)
            }
            .padding(.horizontal, 14).padding(.vertical, 11)
            .contentShape(Rectangle())
        }
        .buttonStyle(PressableCard())
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isLink)
        .accessibilityHint("Opens the post on X")
        .accessibilityIdentifier("post")
    }
}

private struct PostsView: View {
    let title: String
    let posts: [Mention]
    var body: some View {
        ScrollView {
            LazyVStack(spacing: 0) {
                ForEach(posts) { p in
                    PostRow(post: p)
                    if p.id != posts.last?.id { Hairline() }
                }
            }
            .panel(padding: 0).padding(Theme.gutter)
        }
        .detailPage(title)
    }
}

/// Picks the phrase to look for on X.
struct FollowSheet: View {
    @State var siteID: UUID?
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var term = ""
    @State private var busy = false
    @State private var error: String?

    private var site: Site? { model.sites.first { $0.id == siteID } ?? model.sites.first }
    private var trimmed: String { term.replacingOccurrences(of: "\"", with: "").trimmingCharacters(in: .whitespacesAndNewlines) }
    /// The domain and the name in front of it: what people actually type.
    private var ideas: [String] {
        guard let domain = site?.domain else { return [] }
        return [domain.split(separator: ".").first.map(String.init), domain].compactMap { $0 }.filter { $0.count > 1 }
    }

    var body: some View {
        FormSheet(title: "Follow on X", action: "Follow", enabled: (2...80).contains(trimmed.count) && site != nil, busy: busy, submit: save) {
            VStack(alignment: .leading, spacing: 0) {
                VStack(alignment: .leading, spacing: 0) {
                    FieldRow(label: "Phrase", prompt: "xtube", text: $term, id: "phrase")
                        .textInputAutocapitalization(.never).autocorrectionDisabled()
                        .submitLabel(.done)
                    if !ideas.isEmpty {
                        FormRow(label: "") {
                            HStack(spacing: 8) {
                                ForEach(ideas, id: \.self) { idea in Button(idea) { term = idea }.buttonStyle(BoxButton(kind: .secondary)) }
                                Spacer(minLength: 0)
                            }
                        }
                    }
                    if model.sites.count > 1 {
                        PickRow(label: "Website", options: model.sites.map { (UUID?.some($0.id), $0.name) }, selection: $siteID)
                    }
                }
                .padding(.vertical, 6)
                CardFooter { Text("Your brand, domain or @handle. Searched every hour.") }
            }
            .panel(padding: 0)
        }
        .onAppear { siteID = site?.id }
        .errorAlert($error)
    }

    private func save() {
        guard let site, !busy else { return }
        busy = true
        Task {
            defer { busy = false }
            do {
                try await model.follow(trimmed, site: site.id)
                dismiss()
            } catch { self.error = AppModel.text(error) }
        }
    }
}
