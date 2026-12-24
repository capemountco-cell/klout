import SwiftUI

/// People above the line, money below it, and everything about the picked day.
/// Choosing a number changes only the half it belongs to.
struct TrendCard: View {
    let overview: Overview
    let metric: Metric
    let mentions: [MentionDay]
    @State private var picked: Int?

    private var days: [String] { overview.points.map(\.day) }
    private var index: Int { min(picked ?? days.count - 1, days.count - 1) }
    private var people: Metric { metric.isMoney ? .visitors : metric }
    private var money: Metric? {
        metric.isMoney ? metric : overview.points.contains { $0.revenueMinor > 0 } ? .revenue : nil
    }

    var body: some View {
        if days.isEmpty {
            Text("No data for this period yet.").font(.callout).foregroundStyle(Theme.secondary).panel()
        } else {
            VStack(alignment: .leading, spacing: 14) {
                legend
                DayColumns(up: overview.values(people, overview.points), before: overview.hasBefore ? overview.values(people, overview.before ?? []) : [],
                           down: money.map { overview.values($0, overview.points) },
                           upLabel: { people.format($0, currency: overview.currency, compact: true) },
                           downLabel: { (money ?? .revenue).format($0, currency: overview.currency, compact: true) },
                           days: days, markers: ChartDays.markers(mentions, in: days), index: index, pick: pick)
                    .accessibilityElement()
                    .accessibilityLabel(money.map { "\(people.label) and \($0.label.lowercased()) by day" } ?? "\(people.label) by day")
                    .accessibilityValue("\(DayDetail.title(days[index])): \(value(people)) \(people.label.lowercased())" + (money.map { ", \(value($0)) \($0.label.lowercased())" } ?? ""))
                    .accessibilityAdjustableAction { pick(index + ($0 == .increment ? 1 : -1), exact: true) }
                    .accessibilityIdentifier("chart")
                if overview.hasBefore {
                    HStack(spacing: 8) {
                        RoundedRectangle(cornerRadius: 3).fill(ColumnDrawing.ghost).frame(width: 10, height: 10)
                        Text("Grey showing above: the period before was ahead")
                    }
                    .font(.footnote).foregroundStyle(Theme.secondary)
                }
                Hairline()
                DayDetail(overview: overview, index: index, shown: [people, money], posts: mentions.first { $0.day == days[index] }?.count ?? 0) { picked = $0 }
            }
            .panel(padding: 16)
            .sensoryFeedback(.selection, trigger: picked)
        }
    }

    /// `exact` while sliding; a tap prefers a day with posts close to the finger.
    private func pick(_ i: Int, exact: Bool) {
        let i = max(0, min(i, days.count - 1))
        picked = exact ? i : ChartDays.snap(i, to: ChartDays.markers(mentions, in: days), in: days)
    }

    private func value(_ m: Metric) -> String { m.format(Summary(point: overview.points[index]).value(m), currency: overview.currency) }

    /// The picked day's numbers. They name the colours too, so there's no other legend.
    private var legend: some View {
        ViewThatFits(in: .horizontal) {
            HStack(alignment: .top, spacing: 16) {
                figure(people, .leading)
                Spacer(minLength: 0)
                if let money { figure(money, .trailing) }
            }
            VStack(alignment: .leading, spacing: 10) {
                figure(people, .leading)
                if let money { figure(money, .leading) }
            }
        }
    }

    private func figure(_ m: Metric, _ side: HorizontalAlignment) -> some View {
        VStack(alignment: side, spacing: 2) {
            HStack(spacing: 7) {
                RoundedRectangle(cornerRadius: 3).fill(m.color).frame(width: 10, height: 10)
                Text(m.label).font(.subheadline).foregroundStyle(Theme.secondary)
            }
            Text(value(m)).font(.title.weight(.semibold)).tracking(-0.4).monospacedDigit().foregroundStyle(Theme.ink)
                .contentTransition(.numericText())
        }
        .fixedSize()
        .accessibilityElement(children: .combine)
    }
}

extension Metric {
    var isMoney: Bool { self == .revenue || self == .rpv || self == .aov }
    var color: Color { isMoney ? Theme.money : Theme.people }
}

private extension Overview {
    var hasBefore: Bool { (before?.count ?? 0) == points.count && previous.pageviews + previous.revenueMinor > 0 }
    func values(_ m: Metric, _ p: [DailyPoint]) -> [Double] { p.map { Summary(point: $0).value(m) } }
}

struct Avatar: View {
    let url: String?
    let letter: String
    let size: CGFloat
    var body: some View {
        AsyncImage(url: url.flatMap(URL.init)) { $0.resizable().scaledToFill() } placeholder: {
            ZStack {
                Color(rgb: 0x3A3A3E)
                Text(letter).font(.system(size: size * 0.42, weight: .semibold)).foregroundStyle(.white)
            }
        }
        .frame(width: size, height: size)
        .clipShape(Circle())
        .overlay(Circle().strokeBorder(.white.opacity(size < 40 ? 1 : 0.15), lineWidth: size < 40 ? 2 : 1))
        .accessibilityHidden(true)
    }
}

/// The picked day in numbers, with its posts.
private struct DayDetail: View {
    let overview: Overview
    let index: Int
    /// Already above the chart.
    let shown: [Metric?]
    let posts: Int
    let go: (Int) -> Void
    @Environment(AppModel.self) private var model
    @State private var list: [Mention] = []
    @State private var error: String?

    private var point: DailyPoint { overview.points[index] }
    /// The same day of the period before.
    private var then: String? {
        guard overview.hasBefore, let before = overview.before, before.indices.contains(index), let m = shown.compactMap({ $0 }).first else { return nil }
        return "Period before: \(m.format(Summary(point: before[index]).value(m), currency: overview.currency))"
    }
    private struct Key: Equatable { let day: String; let count: Int }

    var body: some View {
        let isToday = index == overview.points.count - 1
        VStack(alignment: .leading, spacing: 14) {
            HStack(spacing: 8) {
                CircleButton(icon: "chevron.left", label: "Previous day") { go(index - 1) }.disabled(index == 0)
                VStack(spacing: 2) {
                    Text(Self.title(point.day)).font(.headline).foregroundStyle(Theme.ink).lineLimit(1).minimumScaleFactor(0.7)
                    if let note = isToday ? "Today so far" : then { Text(note).font(.subheadline).monospacedDigit().foregroundStyle(Theme.secondary).lineLimit(1).minimumScaleFactor(0.7) }
                }
                .frame(maxWidth: .infinity)
                .accessibilityElement(children: .combine)
                .accessibilityIdentifier("pickedDay")
                CircleButton(icon: "chevron.right", label: "Next day") { go(index + 1) }.disabled(isToday)
            }
            VStack(spacing: 0) {
                ForEach([Metric.visitors, .revenue, .rpv, .conversion].filter { !shown.contains($0) }) { m in
                    HStack(spacing: 10) {
                        Text(m.label).foregroundStyle(Theme.secondary)
                        Spacer(minLength: 8)
                        Text(m.format(Summary(point: point).value(m), currency: overview.currency)).fontWeight(.semibold).monospacedDigit().foregroundStyle(Theme.ink)
                    }
                    .font(.body).frame(minHeight: 36)
                    .accessibilityElement(children: .combine)
                }
            }
            if posts > 0 {
                Hairline()
                Text(posts == 1 ? "1 post on X" : "\(Format.count(posts)) posts on X").font(.headline).foregroundStyle(Theme.ink)
                if let error { Text(error).font(.callout).foregroundStyle(Theme.secondary) }
                if list.isEmpty, error == nil { ProgressView().tint(.white).frame(maxWidth: .infinity, minHeight: 72) }
                VStack(spacing: 0) { ForEach(list.prefix(3)) { PostRow(post: $0, lines: 3) } }
                if list.count > 3 {
                    NavigationLink("See all posts") { PostsView(title: Self.title(point.day), posts: list) }.buttonStyle(PillButton(kind: .secondary))
                }
            }
        }
        .task(id: Key(day: point.day, count: posts)) {
            (list, error) = ([], nil)
            guard posts > 0 else { return }
            // Sliding across days shouldn't ask the server for every one.
            try? await Task.sleep(for: .milliseconds(250))
            guard !Task.isCancelled else { return }
            do { list = try await model.posts(day: point.day) } catch {
                if !Task.isCancelled { self.error = AppModel.text(error) }
            }
        }
    }

    static func title(_ day: String) -> String {
        var s = Date.FormatStyle.dateTime.weekday(.wide).day().month(.wide)
        s.timeZone = Period.utc.timeZone
        return Period.date(day)?.formatted(s) ?? day
    }
}

/// Opens the post on X; the whole row is the button.
struct PostRow: View {
    let post: Mention
    var lines: Int?
    var body: some View {
        Link(destination: post.link) {
            HStack(alignment: .top, spacing: 12) {
                Avatar(url: post.avatar, letter: String(post.name.prefix(1)).uppercased(), size: 44)
                VStack(alignment: .leading, spacing: 4) {
                    HStack(spacing: 6) {
                        Text(post.name).fontWeight(.semibold).foregroundStyle(Theme.ink).layoutPriority(1)
                        Text("@\(post.handle)").foregroundStyle(Theme.secondary)
                    }
                    .font(.callout).lineLimit(1)
                    Text(post.body).font(.body).foregroundStyle(Theme.ink).lineLimit(lines).multilineTextAlignment(.leading)
                    Text("\(post.postedAt.formatted(.dateTime.hour().minute())) · \(Format.count(post.views)) views · \(Format.count(post.likes)) likes")
                        .font(.subheadline).monospacedDigit().foregroundStyle(Theme.secondary)
                }
                Spacer(minLength: 0)
            }
            .padding(.vertical, 12)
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
            .padding(.horizontal, 18).panel(padding: 0).padding(Theme.gutter)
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
        FormSheet(title: "Follow a phrase on X", detail: "Your brand, your domain or your @handle. Klout searches every hour.",
                  action: "Follow", enabled: (2...80).contains(trimmed.count) && site != nil, busy: busy, submit: save) {
            GlassField(label: "Phrase", prompt: "xtube", text: $term, id: "phrase")
                .textInputAutocapitalization(.never).autocorrectionDisabled()
                .submitLabel(.done)
            if !ideas.isEmpty {
                VStack(alignment: .leading, spacing: 10) {
                    Eyebrow("Suggestions")
                    Chips(options: ideas.map { ($0, $0) }, selection: $term, scrolls: true)
                }
            }
            if model.sites.count > 1 {
                PickRow(label: "Website", options: model.sites.map { (UUID?.some($0.id), $0.name) }, selection: $siteID)
                    .padding(.horizontal, 20).panel(padding: 0)
            }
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
