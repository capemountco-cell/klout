import SwiftUI

struct RankingsView: View {
    @Environment(AppModel.self) private var model
    @State private var adding = false
    /// Websites that are folded away, separated by spaces.
    @AppStorage("closedDomains") private var closedDomains = ""
    @AppStorage("rankOrder") private var order = RankOrder.rank

    var body: some View {
        NavigationStack {
            Screen(refresh: { await model.loadRankings() }) {
                Headline("Rankings")
            } actions: {
                CircleButton(icon: "plus", label: "Add keyword") { adding = true }
            } content: {
                if model.keywords.isEmpty, model.rankingsLoaded {
                    Text("Pick a keyword and Klout checks your position every day, or every 3 hours for a new launch, then tells you when it moves.")
                        .font(.body).foregroundStyle(Theme.secondary).padding(.bottom, 16)
                    Button("Add a keyword") { adding = true }.buttonStyle(PillButton())
                } else {
                    list
                }
            }
            .navigationDestination(for: Route.self) { if case .keyword(let id) = $0 { KeywordView(id: id) } }
            .sheet(isPresented: $adding) { AddKeywordSheet() }
            .task { await model.loadRankings() }
        }
    }

    @ViewBuilder private var list: some View {
        if model.searchKeyMissing { Notice(icon: "key", text: "Rank checks start once the Serper key is added on the server.") }
        if let error = model.rankingsError { Notice(icon: "exclamationmark.triangle", text: error) }
        if model.keywords.isEmpty { ProgressView().controlSize(.large).tint(.white).frame(maxWidth: .infinity, minHeight: 200) }
        let groups = KeywordGroup.make(model.keywords, by: order)
        if model.keywords.count > 1 {
            Chips(options: RankOrder.allCases.map { ($0, $0.label) }, selection: Binding { order } set: { new in withAnimation(.snappy) { order = new } })
        }
        if groups.count > 1 {
            let allClosed = groups.allSatisfy { closed.contains($0.domain) }
            Button { setClosed(allClosed ? [] : Set(groups.map(\.domain))) } label: {
                Label(allClosed ? "Open all" : "Close all", systemImage: allClosed ? "rectangle.expand.vertical" : "rectangle.compress.vertical")
                    .font(.body.weight(.semibold)).foregroundStyle(Theme.ink)
                    .frame(maxWidth: .infinity, minHeight: Theme.tap, alignment: .leading).contentShape(Rectangle())
            }
            .buttonStyle(PressableCard()).accessibilityIdentifier("toggleAll")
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
                ForEach(g.keywords) { k in
                    Hairline()
                    NavigationLink(value: Route.keyword(k.id)) { KeywordRow(keyword: k) }
                        .buttonStyle(PressableCard())
                        .accessibilityIdentifier("keywordRow")
                }
            }
        }
        .panel(padding: 0)
        .clipShape(RoundedRectangle(cornerRadius: Theme.radius, style: .continuous))
    }

    private func header(_ g: KeywordGroup, open: Bool) -> some View {
        HStack(spacing: 12) {
            SiteIcon(domain: g.domain, name: g.domain)
            VStack(alignment: .leading, spacing: 5) {
                Text(g.domain).font(.title3.weight(.semibold)).foregroundStyle(Theme.ink).lineLimit(1).truncationMode(.middle)
                Text("\(g.keywords.count) \(g.keywords.count == 1 ? "keyword" : "keywords") · \(g.ranked) in top \(Config.rankDepth)")
                    .font(.subheadline).monospacedDigit().foregroundStyle(Theme.secondary)
                if g.rising + g.falling > 0 {
                    HStack(spacing: 12) {
                        if g.rising > 0 { Label("\(g.rising) up", systemImage: "arrow.up").foregroundStyle(Theme.positive) }
                        if g.falling > 0 { Label("\(g.falling) down", systemImage: "arrow.down").foregroundStyle(Theme.negative) }
                    }
                    .font(.subheadline.weight(.semibold)).monospacedDigit()
                }
            }
            Spacer(minLength: 0)
            Image(systemName: "chevron.down").font(.body.weight(.semibold)).foregroundStyle(Theme.secondary)
                .rotationEffect(.degrees(open ? 180 : 0)).frame(width: 28)
        }
        .multilineTextAlignment(.leading)
        .padding(18).frame(maxWidth: .infinity, minHeight: 76, alignment: .leading)
        .contentShape(Rectangle())
    }
}

struct KeywordRow: View {
    let keyword: Keyword
    @Environment(AppModel.self) private var model

    var body: some View {
        let k = keyword
        HStack(spacing: 12) {
            VStack(alignment: .leading, spacing: 5) {
                Text(k.keyword).font(.body.weight(.semibold)).foregroundStyle(Theme.ink).lineLimit(2).multilineTextAlignment(.leading)
                HStack(spacing: 8) {
                    Text(k.country.uppercased()).foregroundStyle(Theme.secondary)
                    if k.isBoosted() { Label("Every 3 hours", systemImage: "bolt.fill").foregroundStyle(Theme.accent) }
                }
                .font(.subheadline.weight(.medium)).lineLimit(1)
                if let last = k.lastRanked { Text("Last \(last)").font(.subheadline).monospacedDigit().foregroundStyle(Theme.secondary).multilineTextAlignment(.leading) }
            }
            Spacer(minLength: 0)
            if model.checking.contains(k.id) {
                ProgressView().controlSize(.large).tint(.white)
            } else {
                VStack(alignment: .trailing, spacing: 6) {
                    Text(k.positionText).font(.title.weight(.semibold)).monospacedDigit().foregroundStyle(Theme.ink)
                    MovementBadge(keyword: k)
                }
            }
            Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(Theme.secondary)
        }
        .padding(.horizontal, 18).padding(.vertical, 14)
        .frame(maxWidth: .infinity, minHeight: 76)
        .contentShape(Rectangle())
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
        VStack(alignment: .leading, spacing: 16) {
            if model.searchKeyMissing { Notice(icon: "key", text: "Rank checks start once the Serper key is added on the server.") }
            if let error = model.rankingsError { Notice(icon: "exclamationmark.triangle", text: error) }
            if mine.isEmpty {
                Text("Pick something people search for. Klout checks where this site comes up in Google and tells you when it moves.")
                    .font(.body).foregroundStyle(Theme.secondary)
            } else {
                VStack(spacing: 0) {
                    ForEach(mine) { k in
                        if k.id != mine.first?.id { Hairline() }
                        NavigationLink(value: Route.keyword(k.id)) { KeywordRow(keyword: k) }
                            .buttonStyle(PressableCard()).accessibilityIdentifier("keywordRow")
                    }
                }
                .panel(padding: 0)
            }
            Button("Track a keyword") { adding = true }.buttonStyle(PillButton(kind: mine.isEmpty ? .primary : .secondary))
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
    let keyword: Keyword

    var body: some View {
        let depth = Config.rankDepth
        switch keyword.movement {
        case .up(let n): badge("arrow.up", "\(n)", Theme.positive, "Up \(n), was #\(keyword.previousPosition ?? 0)")
        case .down(let n): badge("arrow.down", "\(n)", Theme.negative, "Down \(n), was #\(keyword.previousPosition ?? 0)")
        case .entered: badge("arrow.up", "Entered", Theme.positive, "Entered the top \(depth)")
        case .left: badge("arrow.down", "was #\(keyword.previousPosition ?? 0)", Theme.negative, "Left the top \(depth), was #\(keyword.previousPosition ?? 0)")
        case .same: badge("minus", "Same", Theme.secondary, "No change")
        case .outside: badge("minus", "Same", Theme.secondary, "Still outside the top \(depth)")
        case .first: badge("clock", "First check", Theme.secondary, "First check, nothing to compare yet")
        case .unchecked: badge("clock", "Not checked", Theme.secondary, "Not checked yet")
        }
    }

    private func badge(_ icon: String, _ text: String, _ color: Color, _ spoken: String) -> some View {
        HStack(spacing: 4) {
            Image(systemName: icon).font(.footnote.weight(.bold))
            Text(text)
        }
        .font(.subheadline.weight(.semibold)).monospacedDigit().foregroundStyle(color).lineLimit(1)
        .padding(.horizontal, 9).padding(.vertical, 4)
        .background(color.opacity(0.16), in: Capsule())
        .fixedSize()
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(spoken)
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
                VStack(alignment: .leading, spacing: 16) { content(k) }.padding(Theme.gutter)
            }
        }
        .bottomAction {
            let last = model.keywords.first { $0.id == id }?.lastCheckedAt
            let recent = last.map { Date().timeIntervalSince($0) < 15 * 60 } == true
            Button(model.checking.contains(id) ? "Checking Google…" : recent ? "Checked just now" : "Check now") { Task { await model.check(id) } }
                .buttonStyle(PillButton())
                .disabled(model.checking.contains(id) || recent)
        }
        .detailPage(model.keywords.first { $0.id == id }?.keyword ?? "Keyword")
        .task(id: model.keywords.first { $0.id == id }?.lastCheckedAt) {
            do { history = try await Backend.shared.history(id); loaded = true } catch {
                if !Task.isCancelled { self.error = AppModel.text(error) }
            }
        }
        .errorAlert($error)
    }

    @ViewBuilder private func content(_ k: Keyword) -> some View {
        HStack(spacing: 12) {
            Text(k.positionText).font(.largeTitle.weight(.semibold)).tracking(-0.8).monospacedDigit().foregroundStyle(Theme.ink).fixedSize()
                .accessibilityLabel("Google position \(k.positionText)")
            HStack(spacing: 12) {
                MovementBadge(keyword: k)
                if let before = k.previousPosition, k.lastPosition != nil, before != k.lastPosition { Text("Was #\(before)").monospacedDigit() }
                if let best = k.bestPosition { Text("Best #\(best)").monospacedDigit() }
            }
            .font(.callout).foregroundStyle(Theme.secondary).oneLine()
        }

        if model.searchKeyMissing { Notice(icon: "key", text: "Rank checks start once the Serper key is added on the server.") }
        if k.lastPosition == nil, k.lastCheckedAt != nil {
            Text("Not in Google's top \(Config.rankDepth) right now." + (k.lastRanked.map { " Last ranked \($0)." } ?? "")).font(.callout).foregroundStyle(Theme.secondary)
                .accessibilityIdentifier("lastRanked")
        }
        if let a = k.agreement { Notice(icon: "arrow.triangle.branch", text: a) }
        if let e = k.lastError { Notice(icon: "exclamationmark.triangle", text: "The last check failed: \(e). Klout will try again within the hour.") }

        VStack(alignment: .leading, spacing: 8) {
            Toggle(isOn: Binding(get: { k.isBoosted() }, set: { on in
                boosting = true
                Task {
                    defer { boosting = false }
                    do { try await model.setBoost(id, on) } catch { self.error = AppModel.text(error) }
                }
            })) {
                Text("Check every 3 hours").font(.title3.weight(.semibold)).foregroundStyle(Theme.ink)
            }
            .toggleStyle(RowToggle())
            .disabled(boosting).accessibilityIdentifier("boost")
            Text(k.isBoosted() ? "Until \(k.boostUntil!.formatted(.dateTime.weekday(.wide).hour().minute())), then once a day."
                               : "For newly launched sites. Runs for 72 hours, then goes back to once a day.")
                .font(.callout).foregroundStyle(Theme.secondary)
            Text("Uses about 50 to 120 Serper credits a day.").font(.callout).foregroundStyle(Theme.secondary)
        }
        .panel()

        VStack(alignment: .leading, spacing: 14) {
            SectionTitle("History")
            if history.isEmpty {
                Text(loaded ? "Every check is listed here with its time." : "Loading…").font(.callout).foregroundStyle(Theme.secondary)
            } else {
                let ranked = history.filter { $0.position != nil }.count
                Text("Ranked in \(ranked) of \(history.count) \(history.count == 1 ? "check" : "checks")")
                    .font(.callout).monospacedDigit().foregroundStyle(Theme.secondary)
                if ranked > 0 { RankChart(checks: history) }
                RankTimeline(days: RankDay.newest(8, of: history))
                if history.count > 8 {
                    NavigationLink("See all checks") { AllChecks(checks: history) }.buttonStyle(PillButton(kind: .secondary))
                        .accessibilityIdentifier("allChecks")
                }
            }
        }
        .panel()

        VStack(alignment: .leading, spacing: 8) {
            SectionTitle("Alerts")
            BigStepper(title: "Alert me when it moves \(k.alertThreshold) \(k.alertThreshold == 1 ? "place" : "places") or more", value: Binding(get: { k.alertThreshold }, set: { v in
                Task { do { try await model.setThreshold(id, v) } catch { self.error = AppModel.text(error) } }
            }), range: 1...30)
            Text("You're also told when this keyword enters or leaves the top 10, or the top \(Config.rankDepth).")
                .font(.callout).foregroundStyle(Theme.secondary)
        }
        .panel()

        VStack(alignment: .leading, spacing: 0) {
            LabeledRow(label: "Website", value: k.domain)
            Hairline()
            LabeledRow(label: "Country", value: Locale.current.localizedString(forRegionCode: k.country.uppercased()) ?? k.country.uppercased())
            Hairline()
            LabeledRow(label: "Language", value: Locale.current.localizedString(forLanguageCode: k.language) ?? k.language)
            Hairline()
            LabeledRow(label: "Last checked", value: k.lastCheckedAt?.formatted(.relative(presentation: .named)) ?? "Not yet")
        }
        .padding(.horizontal, 20)
        .panel(padding: 0)

        if let link = k.lastUrl.flatMap(URL.init), ["http", "https"].contains(link.scheme) {
            Button { model.page = OpenPage(url: link) } label: { Label("Open the ranking page", systemImage: "globe") }.buttonStyle(PillButton(kind: .secondary))
        }
        Button("Stop tracking", role: .destructive) { confirming = true }
            .buttonStyle(PillButton(kind: .danger))
            .confirmationDialog("Stop tracking “\(k.keyword)”?", isPresented: $confirming, titleVisibility: .visible) {
                Button("Stop tracking", role: .destructive) {
                    Task { do { try await model.deleteKeyword(id); dismiss() } catch { self.error = AppModel.text(error) } }
                }
            } message: { Text("Its history is deleted too.") }
    }
}

/// Every check with its hour: where the site was, or that it wasn't there.
private struct RankTimeline: View {
    let days: [RankDay]

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            ForEach(days) { d in
                VStack(alignment: .leading, spacing: 0) {
                    Text(Self.title(d.day)).font(.subheadline.weight(.semibold)).foregroundStyle(Theme.secondary).padding(.bottom, 4)
                        .accessibilityAddTraits(.isHeader)
                    ForEach(d.checks) { c in
                        if c.id != d.checks.first?.id { Hairline() }
                        row(c)
                    }
                }
            }
        }
    }

    private func row(_ c: RankCheck) -> some View {
        HStack(spacing: 12) {
            Circle().fill(c.position == nil ? Color.clear : Theme.accent).frame(width: 10, height: 10)
                .overlay { if c.position == nil { Circle().strokeBorder(Color.white.opacity(0.4), lineWidth: 1.5) } }
            VStack(alignment: .leading, spacing: 2) {
                Text(c.checkedAt.formatted(date: .omitted, time: .shortened)).font(.body).foregroundStyle(Theme.ink)
                if let seen = c.seenIn, let all = c.searches, seen > 0 {
                    Text("In \(seen) of \(all) searches").font(.subheadline).foregroundStyle(Theme.secondary)
                }
            }
            Spacer(minLength: 8)
            Text(c.position.map { "#\($0)" } ?? "Not found")
                .font(c.position == nil ? .body : .title3.weight(.semibold))
                .foregroundStyle(c.position == nil ? Theme.secondary : Theme.ink)
        }
        .monospacedDigit().frame(minHeight: 52)
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier("check")
    }

    static func title(_ day: Date) -> String {
        Calendar.current.isDateInToday(day) ? "Today" : Calendar.current.isDateInYesterday(day) ? "Yesterday"
            : day.formatted(.dateTime.weekday(.wide).day().month(.wide))
    }
}

private struct AllChecks: View {
    let checks: [RankCheck]
    var body: some View {
        ScrollView {
            RankTimeline(days: RankDay.make(checks)).panel().padding(Theme.gutter)
        }
        .detailPage("All checks")
    }
}

/// One column per check. Taller is closer to #1; a ring means it wasn't found.
private struct RankChart: View {
    let checks: [RankCheck]
    @State private var picked: Int?
    private let height: CGFloat = 216

    var body: some View {
        let shown = Array(checks.suffix(30)), index = min(picked ?? shown.count - 1, shown.count - 1)
        let best = shown.compactMap(\.position).min()
        VStack(alignment: .leading, spacing: 8) {
            HStack(alignment: .firstTextBaseline) {
                Text(Self.when(shown[index].checkedAt)).foregroundStyle(Theme.secondary)
                Spacer(minLength: 8)
                Text(Self.place(shown[index])).font(.title3.weight(.semibold)).foregroundStyle(Theme.ink)
            }
            .font(.subheadline).monospacedDigit()
            Canvas { context, size in
                let width = size.width, floor = size.height - 4, room = size.height - 34
                let lit = ColumnDrawing.box(index, of: shown.count, in: width), band = min(lit.width, 48)
                context.fill(Path(roundedRect: CGRect(x: lit.midX - band / 2, y: 0, width: band, height: size.height), cornerRadius: min(band / 2, 12), style: .continuous),
                             with: .color(Color(rgb: 0x2F2F32)))
                // Where first place would reach.
                var first = Path()
                first.move(to: CGPoint(x: 26, y: floor - room))
                first.addLine(to: CGPoint(x: width, y: floor - room))
                context.stroke(first, with: .color(ColumnDrawing.faint), style: StrokeStyle(lineWidth: 1, dash: [4, 4]))
                context.draw(Text("#1").font(.footnote.weight(.semibold)).foregroundStyle(Theme.secondary), at: CGPoint(x: 0, y: floor - room), anchor: .leading)
                for (i, c) in shown.enumerated() {
                    let b = ColumnDrawing.bar(i, of: shown.count, in: width)
                    if let p = c.position {
                        let h = 18 + CGFloat(Columns.rank(p)) * (room - 18)
                        context.fill(ColumnDrawing.column(b.x, floor - h, b.width, h), with: .color(Theme.accent))
                        // Every number while there's room, then only the ones that matter.
                        if shown.count <= 12 || i == index || (p == best && shown.lastIndex { $0.position == best } == i && abs(i - index) > 3) {
                            ColumnDrawing.label("\(p)", at: b.x + b.width / 2, y: floor - h - 3, in: context, width: width)
                        }
                    } else {
                        let d = min(b.width - 2, 16)
                        context.stroke(Path(ellipseIn: CGRect(x: b.x + (b.width - d) / 2, y: floor - d - 1, width: d, height: d)), with: .color(.white.opacity(0.5)), lineWidth: 1.5)
                    }
                }
            }
            .frame(height: height)
            .overlay { PlotTouch { x, _ in picked = Columns.index(at: x, count: shown.count) } }
            .accessibilityElement()
            .accessibilityLabel("Position at each check. Taller is closer to number 1.")
            .accessibilityValue("\(Self.when(shown[index].checkedAt)): \(Self.place(shown[index]))")
            .accessibilityAdjustableAction { picked = max(0, min(index + ($0 == .increment ? 1 : -1), shown.count - 1)) }
            .accessibilityIdentifier("rankChart")
            Text("Taller is closer to #1. A ring means Google didn't show the site in that check.").font(.footnote).foregroundStyle(Theme.secondary)
        }
        .sensoryFeedback(.selection, trigger: picked)
    }

    private static func when(_ d: Date) -> String { d.formatted(.dateTime.day().month(.abbreviated).hour().minute()) }
    private static func place(_ c: RankCheck) -> String { c.position.map { "#\($0)" } ?? "Not found" }
}

struct AddKeywordSheet: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var keyword = ""
    @State private var siteID: UUID?
    @State private var country = (Locale.current.region?.identifier ?? "US").lowercased()
    @State private var language = Locale.current.language.languageCode?.identifier ?? "en"
    @State private var threshold = 3
    @State private var boost = false
    @State private var busy = false
    @State private var error: String?

    private static let countries: [(value: String, label: String)] = Locale.Region.isoRegions
        .filter { $0.identifier.count == 2 && $0.subRegions.isEmpty }
        .compactMap { r in Locale.current.localizedString(forRegionCode: r.identifier).map { (r.identifier.lowercased(), $0) } }
        .sorted { $0.label.localizedCompare($1.label) == .orderedAscending }
    private static let languages: [(value: String, label: String)] = ["ar", "da", "de", "en", "es", "fi", "fr", "hi", "id", "it", "ja", "ko", "nl", "no", "pl", "pt", "ru", "sv", "th", "tr", "uk", "vi", "zh"]
        .map { ($0, Locale.current.localizedString(forLanguageCode: $0) ?? $0) }

    private static func name(_ value: String, in all: [(value: String, label: String)]) -> String { all.first { $0.value == value }?.label ?? value }
    private var site: Site? { model.sites.first { $0.id == siteID } }
    private var domain: String? { site?.domain.flatMap(Host.normalize) }
    private var trimmed: String { keyword.trimmingCharacters(in: .whitespacesAndNewlines) }

    var body: some View {
        FormSheet(title: "Track a keyword", action: "Start tracking",
                  enabled: !trimmed.isEmpty && trimmed.count <= 120 && domain != nil, busy: busy, submit: save) {
            GlassField(label: "What people search for", prompt: "xtube", text: $keyword, id: "keyword")
                .textInputAutocapitalization(.never).submitLabel(.done)
            PickRow(label: "Website", options: model.sites.map { (UUID?.some($0.id), $0.name) }, selection: $siteID)
                .padding(.horizontal, 20).panel(padding: 0)
            if site != nil, domain == nil { Notice(icon: "globe", text: "This site has no domain. Add one with Edit, on its Setup page.") }
            VStack(alignment: .leading, spacing: 6) {
                Toggle(isOn: $boost) { Text("Just launched?").font(.body.weight(.semibold)).foregroundStyle(Theme.ink) }
                    .toggleStyle(RowToggle()).accessibilityIdentifier("boostNew")
                Text("Checks every 3 hours for 72 hours, then once a day. Uses about 50 to 120 Serper credits a day.")
                    .font(.callout).foregroundStyle(Theme.secondary)
            }
            .panel()
            Fold(title: "More options", detail: "\(Self.name(country, in: Self.countries)) · \(Self.name(language, in: Self.languages)) · alert at \(threshold) \(threshold == 1 ? "place" : "places")", id: "moreOptions") {
                PickRow(label: "Country", options: Self.countries, selection: $country)
                Hairline()
                PickRow(label: "Language", options: Self.languages, selection: $language)
                Hairline()
                BigStepper(title: "Alert me when it moves \(threshold) \(threshold == 1 ? "place" : "places") or more", value: $threshold, range: 1...30)
            }
        }
        .onAppear {
            siteID = siteID ?? model.siteID ?? model.sites.first?.id
            if !Self.languages.contains(where: { $0.value == language }) { language = "en" }
            if !Self.countries.contains(where: { $0.value == country }) { country = "us" }
        }
        .errorAlert($error)
    }

    private func save() {
        guard let siteID, let domain else { return }
        busy = true
        Task {
            defer { busy = false }
            do {
                try await model.addKeyword(site: siteID, keyword: trimmed, domain: domain, country: country, language: language, threshold: threshold, boost: boost)
                dismiss()
            } catch { self.error = AppModel.text(error) }
        }
    }
}
