import SwiftUI

struct RankingsView: View {
    @Environment(AppModel.self) private var model
    @State private var adding = false
    /// Websites that are folded away, separated by spaces.
    @AppStorage("closedDomains") private var closedDomains = ""
    @AppStorage("rankOrder") private var order = RankOrder.rank
    @State private var path: [Route] = []

    var body: some View {
        NavigationStack(path: $path) {
            Screen(name: "Rankings", refresh: { await model.loadRankings() }) {
                Headline("Rankings")
            } actions: {
                if !model.keywords.isEmpty { CheckAllButton() }
                IconButton(icon: "plus", label: "Add keyword") { adding = true }
            } content: {
                if model.keywords.isEmpty, model.rankingsLoaded {
                    Text("Pick a keyword and Klout checks your position every day, or every 3 hours for a new launch, then tells you when it moves.")
                        .font(.subheadline).foregroundStyle(Theme.secondary).padding(.horizontal, 4)
                    Button("Add a keyword") { adding = true }.buttonStyle(BoxButton())
                } else {
                    list
                }
            }
            .navigationDestination(for: Route.self) { if case .keyword(let id) = $0 { KeywordView(id: id) } }
            .onChange(of: model.homeTaps[AppTab.rankings.rawValue]) { _, _ in path = [] }
            .sheet(isPresented: $adding) { AddKeywordSheet() }
            .task { await model.loadRankings() }
            .task { await model.loadCheckSettings() }
        }
    }

    @ViewBuilder private var list: some View {
        if model.searchKeyMissing { Notice(icon: "key.fill", text: "Rank checks start once the Serper key is added on the server.") }
        if let error = model.rankingsError { Notice(icon: "exclamationmark.triangle.fill", text: error) }
        if model.keywords.isEmpty { ProgressView().controlSize(.large).tint(.white).frame(maxWidth: .infinity, minHeight: 200) }
        let groups = KeywordGroup.make(model.keywords, by: order)
        if model.keywords.count > 1 {
            HStack(spacing: 8) {
                Segments(options: RankOrder.allCases.map { .init(value: $0, label: $0.label) }, selection: Binding { order } set: { new in withAnimation(.snappy) { order = new } })
                Spacer(minLength: 0)
                if groups.count > 1 {
                    let allClosed = groups.allSatisfy { closed.contains($0.domain) }
                    Button { setClosed(allClosed ? [] : Set(groups.map(\.domain))) } label: { HeaderLink(allClosed ? "Open all" : "Close all") }
                        .buttonStyle(PressableCard()).accessibilityIdentifier("toggleAll")
                }
            }
            .padding(.trailing, 4)
        }
        ForEach(groups) { group($0) }
    }

    // MARK: Websites

    private var closed: Set<String> { Set(closedDomains.split(separator: " ").map(String.init)) }
    private func setClosed(_ domains: Set<String>) { withAnimation(.snappy) { closedDomains = domains.sorted().joined(separator: " ") } }

    /// A website with its keywords. Tapping its name opens or closes it.
    private func group(_ g: KeywordGroup) -> some View {
        let open = !closed.contains(g.domain)
        return VStack(spacing: 0) {
            Button { setClosed(open ? closed.union([g.domain]) : closed.subtracting([g.domain])) } label: { header(g, open: open) }
                .buttonStyle(PressableCard())
                .accessibilityElement(children: .combine)
                .accessibilityValue(open ? "Open" : "Closed")
                .accessibilityIdentifier("domain")
            if open {
                Hairline()
                KeywordRows(keywords: g.keywords)
            }
        }
        .panel(padding: 0)
    }

    private func header(_ g: KeywordGroup, open: Bool) -> some View {
        HStack(spacing: 8) {
            SiteIcon(domain: g.domain, name: g.domain, size: 24)
            Text(g.domain).font(.subheadline.weight(.semibold)).foregroundStyle(Theme.ink).lineLimit(1).truncationMode(.middle)
            Chip("\(g.keywords.count)").accessibilityLabel(g.keywords.count == 1 ? "1 keyword" : "\(g.keywords.count) keywords")
            Spacer(minLength: 8)
            if g.rising > 0 { MoveMark(text: "\(g.rising) up", color: Theme.positive) }
            if g.falling > 0 { MoveMark(text: "\(g.falling) down", color: Theme.negative) }
            Image(systemName: "chevron.down").font(.caption.weight(.semibold)).foregroundStyle(Theme.secondary)
                .rotationEffect(.degrees(open ? 180 : 0)).frame(width: 14)
        }
        .cardRow(minHeight: 46)
    }
}

/// Checks every keyword now, and says how far it is.
private struct CheckAllButton: View {
    @Environment(AppModel.self) private var model
    var body: some View {
        let recent = Keyword.checkable(model.keywords).isEmpty
        Button { Task { await model.checkAll() } } label: {
            if let p = model.checkingAll {
                HStack(spacing: 7) {
                    ProgressView().controlSize(.small).tint(.white)
                    Text("\(p.done) of \(p.total)").monospacedDigit()
                }
                .accessibilityLabel("Checking, \(p.done) of \(p.total)")
            } else { Text(recent ? "All checked" : "Check all") }
        }
        .buttonStyle(BoxButton(kind: .secondary))
        .disabled(model.checkingAll != nil || recent)
        .accessibilityIdentifier("checkAll")
    }
}

/// Keywords one under the other, and what the bolt means.
private struct KeywordRows: View {
    let keywords: [Keyword]
    @Environment(AppModel.self) private var model
    var body: some View {
        VStack(spacing: 0) {
            ForEach(keywords) { k in
                // The country matters only when a phrase is tracked in several.
                SwipeRow(id: k.id, name: k.keyword, wait: model.checking.contains(k.id) ? "Checking" : k.checkedRecently() ? "Just checked" : nil,
                         check: { Task { await model.check(k.id) } }, delete: { try await model.deleteKeyword(k.id) }) {
                    NavigationLink(value: Route.keyword(k.id)) { KeywordRow(keyword: k, showsCountry: keywords.contains { $0.id != k.id && $0.keyword == k.keyword }) }
                        .buttonStyle(RowStyle())
                        .accessibilityIdentifier("keywordRow")
                }
            }
        }
        .animation(.snappy, value: keywords.map(\.id))
        .padding(.vertical, 4)
        if keywords.contains(where: { $0.isBoosted() }) {
            CardFooter {
                Image(systemName: "bolt.fill").foregroundStyle(Theme.warning)
                Text(keywords.allSatisfy { $0.isBoosted() } ? "Checked every 3 hours" : model.autoCheck == false ? "Checked every 3 hours. Others only when you ask." : "Checked every 3 hours. Others daily.")
            }
        }
    }
}

struct KeywordRow: View {
    let keyword: Keyword
    var showsCountry = false
    @Environment(AppModel.self) private var model

    var body: some View {
        let k = keyword
        HStack(spacing: 10) {
            Circle().fill(k.climb > 0 ? Theme.positive : k.climb < 0 ? Theme.negative : Theme.empty).frame(width: 7, height: 7).accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 1) {
                HStack(spacing: 5) {
                    Text(k.keyword).font(.subheadline.weight(.medium)).foregroundStyle(Theme.ink).lineLimit(1)
                    if showsCountry { Text(k.country.uppercased()).quiet() }
                    if k.isBoosted() { Image(systemName: "bolt.fill").font(.caption2).foregroundStyle(Theme.warning).accessibilityLabel("Every 3 hours") }
                }
                if let last = k.lastRanked { Text("Last \(last)").quiet().monospacedDigit().oneLine() }
            }
            Spacer(minLength: 4)
            if model.checking.contains(k.id) {
                ProgressView().tint(.white)
            } else {
                MovementBadge(keyword: k)
                Chip(k.positionText).frame(minWidth: 46, alignment: .trailing).fixedSize()
            }
        }
        .cardRow()
        .accessibilityElement(children: .combine)
    }
}

/// One site's keywords, on its own page.
struct GoogleSection: View {
    let siteID: UUID
    @Environment(AppModel.self) private var model
    @State private var adding = false

    var body: some View {
        let mine = RankOrder.rank.sorted(model.keywords.filter { $0.siteId == siteID })
        VStack(alignment: .leading, spacing: 10) {
            if model.searchKeyMissing { Notice(icon: "key.fill", text: "Rank checks start once the Serper key is added on the server.") }
            if let error = model.rankingsError { Notice(icon: "exclamationmark.triangle.fill", text: error) }
            VStack(alignment: .leading, spacing: 0) {
                CardHeader(title: "Keywords", count: mine.isEmpty ? nil : mine.count) {
                    if let last = mine.compactMap(\.lastCheckedAt).max() { Text(last.formatted(.relative(presentation: .named))).quiet() }
                }
                if mine.isEmpty {
                    Text("Pick something people search for. Klout checks where this site comes up in Google and tells you when it moves.").quiet().padding(14)
                } else {
                    KeywordRows(keywords: mine)
                }
                Hairline()
                Button { adding = true } label: {
                    HStack(spacing: 10) {
                        Tile(icon: "plus")
                        Text("Track a keyword").font(.subheadline.weight(.medium)).foregroundStyle(Theme.ink)
                    }
                    .cardRow(minHeight: 48)
                }
                .buttonStyle(RowStyle())
            }
            .panel(padding: 0)
        }
        .sheet(isPresented: $adding) { AddKeywordSheet() }
        .task { await model.loadRankings() }
    }
}

extension Keyword {
    var positionText: String {
        lastPosition.map { "#\($0)" } ?? (lastCheckedAt == nil ? "–" : "\(Config.rankDepth)+")
    }

    /// "#30 today at 4:57 PM", once it has dropped out.
    var lastRanked: String? {
        guard lastPosition == nil, let p = rankedPosition, let at = rankedAt else { return nil }
        let time = at.formatted(date: .omitted, time: .shortened)
        let day = Calendar.current.isDateInToday(at) ? "today" : Calendar.current.isDateInYesterday(at) ? "yesterday" : at.formatted(.dateTime.day().month(.abbreviated))
        return "#\(p) \(day) at \(time)"
    }
}

/// Which way a keyword went since the check before: an arrow, a number and a
/// word, so it never depends on colour alone.
struct MovementBadge: View {
    let movement: Movement
    /// Where it was before.
    let was: Int?

    init(movement: Movement, was: Int?) { (self.movement, self.was) = (movement, was) }
    init(keyword k: Keyword) { self.init(movement: k.movement, was: k.previousPosition) }

    var body: some View {
        let depth = Config.rankDepth
        switch movement {
        case .up(let n): badge("arrow.up", "\(n)", Theme.positive, "Up \(n), was #\(was ?? 0)")
        case .down(let n): badge("arrow.down", "\(n)", Theme.negative, "Down \(n), was #\(was ?? 0)")
        case .entered: badge("arrow.up", "New", Theme.positive, "Entered the top \(depth)")
        case .left: badge("arrow.down", "Out", Theme.negative, "Left the top \(depth), was #\(was ?? 0)")
        case .same: badge(nil, "Same", Theme.secondary, "No change")
        case .outside: badge(nil, "Same", Theme.secondary, "Still outside the top \(depth)")
        case .first: badge(nil, "First check", Theme.secondary, "First check, nothing to compare yet")
        case .unchecked: badge(nil, "Not checked", Theme.secondary, "Not checked yet")
        }
    }

    private func badge(_ icon: String?, _ text: String, _ color: Color, _ spoken: String) -> some View {
        MoveMark(icon: icon, text: text, color: color)
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(spoken)
    }
}

/// An arrow and a number.
struct MoveMark: View {
    var icon: String?
    let text: String
    let color: Color
    var body: some View {
        HStack(spacing: 2) {
            if let icon { Image(systemName: icon).font(.caption2.weight(.bold)) }
            Text(text)
        }
        .font(.footnote.weight(.medium)).monospacedDigit().foregroundStyle(color).lineLimit(1).fixedSize()
    }
}

struct KeywordView: View {
    let id: UUID
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var history: [RankCheck] = []
    @State private var loaded = false
    @State private var confirming = false
    @State private var boosting = false
    @State private var error: String?

    var body: some View {
        ScrollView {
            if let k = model.keywords.first(where: { $0.id == id }) {
                VStack(alignment: .leading, spacing: 10) { content(k) }.padding(.horizontal, Theme.gutter).padding(.top, 6).padding(.bottom, 16)
            }
        }
        .detailPage(model.keywords.first { $0.id == id }?.keyword ?? "Keyword")
        .toolbar {
            let recent = model.keywords.first { $0.id == id }?.checkedRecently() == true
            Button(model.checking.contains(id) ? "Checking…" : recent ? "Checked" : "Check now") { Task { await model.check(id) } }
                .buttonStyle(BoxButton())
                .disabled(model.checking.contains(id) || recent)
        }
        .task(id: model.keywords.first { $0.id == id }?.lastCheckedAt) {
            do { history = try await Backend.shared.history(id); loaded = true } catch {
                if !Task.isCancelled { self.error = AppModel.text(error) }
            }
        }
        .errorAlert($error)
    }

    @ViewBuilder private func content(_ k: Keyword) -> some View {
        if model.searchKeyMissing { Notice(icon: "key.fill", text: "Rank checks start once the Serper key is added on the server.") }
        if let e = k.lastError { Notice(icon: "exclamationmark.triangle.fill", text: "The last check failed: \(e). Klout will try again within the hour.") }

        let ranked = history.filter { $0.position != nil }.count
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 8) {
                SiteIcon(domain: k.domain, name: k.domain, size: 24)
                Text(k.domain).font(.subheadline.weight(.semibold)).foregroundStyle(Theme.ink).lineLimit(1).truncationMode(.middle)
                Spacer(minLength: 8)
                Text("\(k.country.uppercased()), \(Locale.current.localizedString(forLanguageCode: k.language) ?? k.language)").quiet().lineLimit(1)
            }
            .padding(.horizontal, 14).frame(minHeight: 44)
            Hairline()
            RankFigure(keyword: k, history: history).padding(14)
            CardFooter {
                Text(ranked > 0 ? "Higher is closer to #1. Out means not found." : k.lastCheckedAt.map { "Checked \($0.formatted(.relative(presentation: .named)))" } ?? "Not checked yet")
            }
        }
        .panel(padding: 0)

        VStack(alignment: .leading, spacing: 0) {
            CardHeader(title: "History", count: history.isEmpty ? nil : history.count) {
                if history.count > 6 {
                    NavigationLink { AllChecks(checks: history) } label: { HeaderLink("View all") }.buttonStyle(PressableCard()).accessibilityIdentifier("allChecks")
                }
            }
            if history.isEmpty {
                Text(loaded ? "Every check is listed here with its time." : "Loading…").quiet().cardRow()
            } else {
                RankTimeline(days: RankDay.newest(6, of: history)).padding(.vertical, 4)
                CardFooter { Text("Ranked in \(ranked) of \(history.count) \(history.count == 1 ? "check" : "checks")") }
            }
        }
        .panel(padding: 0)

        VStack(alignment: .leading, spacing: 0) {
            CardHeader(title: "Checks and alerts")
            VStack(spacing: 0) {
                Toggle(isOn: Binding(get: { k.isBoosted() }, set: { on in
                    boosting = true
                    Task {
                        defer { boosting = false }
                        do { try await model.setBoost(id, on) } catch { self.error = AppModel.text(error) }
                    }
                })) { Text("Every 3 hours") }
                    .toggleStyle(SwitchRow(icon: "bolt.fill", color: Theme.warning, detail: "For new launches. Lasts 72 hours."))
                    .disabled(boosting).accessibilityIdentifier("boost")
                AlertStepper(value: Binding(get: { k.alertThreshold }, set: { v in
                    Task { do { try await model.setThreshold(id, v) } catch { self.error = AppModel.text(error) } }
                }))
            }
            .padding(.vertical, 4)
            CardFooter {
                Text(k.isBoosted() ? "Until \(k.boostUntil!.formatted(.dateTime.weekday(.wide).hour().minute())), then once a day."
                                   : "Every 3 hours uses 50 to 120 Serper credits a day.")
            }
        }
        .panel(padding: 0)

        HStack {
            if let link = k.lastUrl.flatMap(URL.init), ["http", "https"].contains(link.scheme) {
                Button { model.page = OpenPage(url: link) } label: { Label("Open page", systemImage: "arrow.up.right") }.buttonStyle(BoxButton(kind: .secondary))
            }
            Spacer(minLength: 8)
            Button(role: .destructive) { confirming = true } label: { Label("Stop tracking", systemImage: "trash") }
                .buttonStyle(BoxButton(kind: .danger))
                .confirmationDialog("Stop tracking “\(k.keyword)”?", isPresented: $confirming, titleVisibility: .visible) {
                    Button("Stop tracking", role: .destructive) {
                        Task { do { try await model.deleteKeyword(id); dismiss() } catch { self.error = AppModel.text(error) } }
                    }
                } message: { Text("Its history is deleted too.") }
        }
    }
}

/// Every check with its hour: where the site was, or that it wasn't there.
private struct RankTimeline: View {
    let days: [RankDay]

    var body: some View {
        VStack(spacing: 0) {
            ForEach(days) { d in ForEach(d.checks) { row($0, Self.title(d.day)) } }
        }
    }

    private func row(_ c: RankCheck, _ day: String) -> some View {
        HStack(spacing: 10) {
            Circle().fill(c.position == nil ? Theme.empty : Theme.people).frame(width: 7, height: 7)
            HStack(alignment: .firstTextBaseline, spacing: 7) {
                Text(c.checkedAt.formatted(date: .omitted, time: .shortened)).font(.subheadline.weight(.medium)).foregroundStyle(Theme.ink)
                if let seen = c.seenIn, let all = c.searches, seen > 0 { Text("\(day), in \(seen) of \(all) searches").quiet() } else { Text(day).quiet() }
            }
            .lineLimit(1)
            Spacer(minLength: 8)
            if let p = c.position { Chip("#\(p)") } else { Text("Not found").quiet() }
        }
        .monospacedDigit().cardRow(minHeight: 40)
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier("check")
    }

    static func title(_ day: Date) -> String {
        Calendar.current.isDateInToday(day) ? "today" : Calendar.current.isDateInYesterday(day) ? "yesterday" : day.formatted(.dateTime.day().month(.abbreviated))
    }
}

private struct AllChecks: View {
    let checks: [RankCheck]
    var body: some View {
        ScrollView {
            RankTimeline(days: RankDay.make(checks)).padding(.vertical, 4).panel(padding: 0).padding(Theme.gutter)
        }
        .detailPage("All checks")
    }
}

private extension RankCheck {
    var when: String { checkedAt.formatted(.dateTime.day().month(.abbreviated).hour().minute()) }
}

/// The position in large, and the chart that sets it: sliding along the chart
/// rolls the number, its arrow and its time to that check.
private struct RankFigure: View {
    let keyword: Keyword
    let history: [RankCheck]
    /// nil follows the newest check.
    @State private var picked: Int?
    @Environment(\.accessibilityReduceMotion) private var still

    var body: some View {
        let k = keyword, shown = Array(history.suffix(30)), last = shown.count - 1
        let index = picked.flatMap { id in shown.firstIndex { $0.id == id } } ?? last
        let past = index < last ? shown[index] : nil
        let text: String = past.map { $0.position.map { "#\($0)" } ?? "\(Config.rankDepth)+" } ?? k.positionText
        let place: Int? = past.map(\.position) ?? k.lastPosition
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 8) {
                VStack(alignment: .leading, spacing: 1) {
                    HStack(alignment: .firstTextBaseline, spacing: 9) {
                        Text(text).font(.title.weight(.medium)).tracking(-0.5).monospacedDigit().foregroundStyle(Theme.ink).fixedSize()
                            .contentTransition(.numericText(value: Double(-(place ?? Config.rankDepth + 1))))
                            .accessibilityLabel("Google position \(text)")
                            .accessibilityIdentifier("position")
                        if let past { MovementBadge(movement: movement(of: past), was: before(past)?.position) } else { MovementBadge(keyword: k) }
                    }
                    if let at = past?.when ?? shown.last?.when {
                        Text(past == nil ? "Latest check, \(at)" : at).font(.footnote).monospacedDigit()
                            .foregroundStyle(past == nil ? Theme.secondary : Theme.people).oneLine()
                            .accessibilityIdentifier("positionTime")
                    }
                }
                Spacer(minLength: 8)
                if past != nil {
                    Button { picked = nil } label: { HeaderLink("Show latest") }.buttonStyle(PressableCard()).accessibilityIdentifier("showLatest")
                } else if let best = k.bestPosition {
                    Text("Best #\(best)").quiet().monospacedDigit().fixedSize()
                }
            }
            .frame(minHeight: Theme.tap)
            .animation(still ? nil : .snappy(duration: 0.25), value: index)
            // About the newest check, so it steps back for an older one without moving the chart.
            Group {
                if k.lastPosition == nil, k.lastCheckedAt != nil {
                    Text("Not in Google's top \(Config.rankDepth) right now." + (k.lastRanked.map { " Last ranked \($0)." } ?? "")).quiet()
                        .accessibilityIdentifier("lastRanked")
                }
                if let a = k.agreement { Text(a).quiet() }
            }
            .opacity(past == nil ? 1 : 0.35)
            if shown.contains(where: { $0.position != nil }) {
                RankChart(shown: shown, index: index) { picked = $0 == last ? nil : shown[$0].id }.padding(.top, 2)
            }
        }
        .sensoryFeedback(.selection, trigger: index)
        // A new check is what matters now.
        .onChange(of: history.last?.id) { _, _ in picked = nil }
    }

    private func before(_ c: RankCheck) -> RankCheck? {
        history.firstIndex { $0.id == c.id }.flatMap { $0 > 0 ? history[$0 - 1] : nil }
    }
    private func movement(of c: RankCheck) -> Movement {
        before(c).map { Movement(from: $0.position, to: c.position) } ?? .first
    }
}

/// A point per check, #1 at the top. The line breaks where the site wasn't found.
private struct RankChart: View {
    let shown: [RankCheck]
    let index: Int
    let pick: (Int) -> Void
    private let gutter: CGFloat = 38

    var body: some View {
        let ranks = Plot.ranks(shown.compactMap(\.position))
        Canvas { context, size in
            let width = size.width - gutter, top: CGFloat = 12, room: CGFloat = 100, out: CGFloat = 134
            for r in ranks {
                let y = top + CGFloat(Plot.depth(r, in: ranks)) * room
                LineDrawing.rule(to: width, y: y, in: context)
                LineDrawing.mark("#\(r)", y: y, in: context, width: size.width)
            }
            LineDrawing.mark("Out", y: out, in: context, width: size.width)
            let x = { (i: Int) in LineDrawing.x(i, of: shown.count, in: width) }
            LineDrawing.cursor(x(index), height: out + 6, in: context)

            let found = shown.enumerated().compactMap { i, c in c.position.map { (i: i, at: CGPoint(x: x(i), y: top + CGFloat(Plot.depth($0, in: ranks)) * room)) } }
            var run: [CGPoint] = []
            for (n, f) in found.enumerated() {
                if n > 0, found[n - 1].i != f.i - 1 {
                    context.stroke(LineDrawing.curve(run), with: .color(Theme.people), style: LineDrawing.style(2))
                    context.stroke(LineDrawing.curve([found[n - 1].at, f.at]), with: .color(Theme.muted), style: LineDrawing.style(1.5, dash: [1, 4]))
                    run = []
                }
                run.append(f.at)
            }
            context.stroke(LineDrawing.curve(run), with: .color(Theme.people), style: LineDrawing.style(2))
            for f in found where f.i != index { LineDrawing.dot(f.at, radius: 3, color: Theme.people, in: context) }
            // The one the number above is about.
            if let f = found.first(where: { $0.i == index }) {
                context.fill(Path(ellipseIn: CGRect(x: f.at.x - 11, y: f.at.y - 11, width: 22, height: 22)), with: .color(Theme.people.opacity(0.3)))
                LineDrawing.dot(f.at, radius: 5.5, color: Theme.people, in: context)
            }
            for (i, c) in shown.enumerated() where c.position == nil {
                let r: CGFloat = i == index ? 5 : 3, ring = Path(ellipseIn: CGRect(x: x(i) - r, y: out - r, width: r * 2, height: r * 2))
                context.fill(ring, with: .color(Theme.cardBottom))
                context.stroke(ring, with: .color(i == index ? Theme.ink : Theme.secondary), lineWidth: 1.5)
            }
        }
        .frame(height: 142)
        .overlay { PlotTouch { x, _ in pick(Plot.index(at: x, count: shown.count)) }.padding(.trailing, gutter) }
        .accessibilityElement()
        .accessibilityLabel("Position at each check. Higher is closer to number 1.")
        .accessibilityValue("\(shown[index].when): \(shown[index].position.map { "#\($0)" } ?? "Not found")")
        .accessibilityAdjustableAction { pick(max(0, min(index + ($0 == .increment ? 1 : -1), shown.count - 1))) }
        .accessibilityIdentifier("rankChart")
    }
}

struct AddKeywordSheet: View {
    /// One of your websites, an address tracked before, or a new one.
    private enum Target: Hashable { case site(UUID), tracked(String), other }

    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var keyword = ""
    @State private var target = Target.other
    @State private var address = ""
    @State private var country = (Locale.current.region?.identifier ?? "US").lowercased()
    @State private var language = Locale.current.language.languageCode?.identifier ?? "en"
    @State private var threshold = 1
    @State private var boost = false
    @State private var busy = false
    @State private var error: String?

    private static let countries: [(value: String, label: String)] = Locale.Region.isoRegions
        .filter { $0.identifier.count == 2 && $0.subRegions.isEmpty }
        .compactMap { r in Locale.current.localizedString(forRegionCode: r.identifier).map { (r.identifier.lowercased(), $0) } }
        .sorted { $0.label.localizedCompare($1.label) == .orderedAscending }
    private static let languages: [(value: String, label: String)] = ["ar", "da", "de", "en", "es", "fi", "fr", "hi", "id", "it", "ja", "ko", "nl", "no", "pl", "pt", "ru", "sv", "th", "tr", "uk", "vi", "zh"]
        .map { ($0, Locale.current.localizedString(forLanguageCode: $0) ?? $0) }

    private var site: Site? { if case .site(let id) = target { model.sites.first { $0.id == id } } else { nil } }
    private var domain: String? {
        switch target {
        case .site: site?.domain.flatMap(Host.normalize)
        case .tracked(let domain): domain
        case .other: Host.normalize(address)
        }
    }
    private var targets: [(value: Target, label: String)] {
        let mine = Set(model.sites.map(\.id))
        let tracked = Set(model.keywords.filter { !mine.contains($0.siteId) }.map(\.domain)).sorted()
        var all: [(value: Target, label: String)] = [(Target.other, "Another website")]
        for s in model.sites { all.append((Target.site(s.id), s.name)) }
        for d in tracked { all.append((Target.tracked(d), d)) }
        return all
    }
    private var trimmed: String { keyword.trimmingCharacters(in: .whitespacesAndNewlines) }

    var body: some View {
        FormSheet(title: "Track a keyword", action: "Start", enabled: !trimmed.isEmpty && trimmed.count <= 120 && domain != nil, busy: busy, submit: save) {
            VStack(spacing: 0) {
                FieldRow(label: "Search term", prompt: "xtube", text: $keyword, id: "keyword")
                    .textInputAutocapitalization(.never).submitLabel(.done)
                if targets.count > 1 { PickRow(label: "Website", options: targets, selection: $target) }
                if target == .other {
                    FieldRow(label: targets.count > 1 ? "Address" : "Website", prompt: "example.com", text: $address, id: "address")
                        .textInputAutocapitalization(.never).autocorrectionDisabled().keyboardType(.URL).submitLabel(.done)
                    Text("Any website works. There's no code to add: Klout only looks it up in Google.")
                        .quiet().frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 14).padding(.vertical, 6)
                }
                PickRow(label: "Country", options: Self.countries, selection: $country)
                PickRow(label: "Language", options: Self.languages, selection: $language)
            }
            .padding(.vertical, 6)
            .panel(padding: 0)
            if site != nil, domain == nil { Notice(icon: "globe", text: "This site has no domain. Add one with Edit, on its page.") }
            VStack(spacing: 0) {
                CardHeader(title: "Checks and alerts")
                VStack(spacing: 0) {
                    Toggle(isOn: $boost) { Text("Every 3 hours") }
                        .toggleStyle(SwitchRow(icon: "bolt.fill", color: Theme.warning, detail: "For new launches. Lasts 72 hours.")).accessibilityIdentifier("boostNew")
                    AlertStepper(value: $threshold)
                }
                .padding(.vertical, 4)
                CardFooter { Text("Every 3 hours uses 50 to 120 Serper credits a day.") }
            }
            .panel(padding: 0)
        }
        .onAppear {
            if let id = model.siteID ?? model.sites.first?.id { target = .site(id) }
            if !Self.languages.contains(where: { $0.value == language }) { language = "en" }
            if !Self.countries.contains(where: { $0.value == country }) { country = "us" }
        }
        .errorAlert($error)
    }

    private func save() {
        guard let domain else { return }
        busy = true
        Task {
            defer { busy = false }
            do {
                try await model.addKeyword(site: site?.id, keyword: trimmed, domain: domain, country: country, language: language, threshold: threshold, boost: boost)
                dismiss()
            } catch { self.error = AppModel.text(error) }
        }
    }
}
