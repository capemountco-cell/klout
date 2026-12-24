import Charts
import SwiftUI

struct RankingsView: View {
    @Environment(AppModel.self) private var model
    @State private var adding = false
    /// Websites that are folded away, separated by spaces.
    @AppStorage("closedDomains") private var closedDomains = ""

    var body: some View {
        NavigationStack {
            Screen(refresh: { await model.loadRankings() }) {
                CircleButton(icon: "plus", label: "Add keyword") { adding = true }
            } content: {
                if model.keywords.isEmpty, model.rankingsLoaded {
                    ScreenTitle(eyebrow: "Google rankings", first: "Know where\nyou rank. ", second: "Every day.")
                    Text("Pick a keyword and Klout checks your position every day, or every 3 hours for a new launch, then tells you when it moves.")
                        .font(.body).foregroundStyle(Theme.secondary).padding(.bottom, 16)
                    Button("Add a keyword") { adding = true }.buttonStyle(PillButton())
                } else {
                    ScreenTitle(eyebrow: "Google rankings", first: "Your positions")
                    list
                }
            }
            .navigationDestination(for: UUID.self) { KeywordView(id: $0) }
            .sheet(isPresented: $adding) { AddKeywordSheet() }
            .task { await model.loadRankings() }
            .onReceive(NotificationCenter.default.publisher(for: NotificationHandler.opened)) { _ in Task { await model.loadRankings() } }
        }
    }

    @ViewBuilder private var list: some View {
        if model.searchKeyMissing { Notice(icon: "key", text: "Rank checks start once the Serper key is added on the server.") }
        if let error = model.rankingsError { Notice(icon: "exclamationmark.triangle", text: error) }
        if model.keywords.isEmpty { ProgressView().controlSize(.large).tint(.white).frame(maxWidth: .infinity, minHeight: 200) }
        let groups = KeywordGroup.make(model.keywords)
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
        if !model.alerts.isEmpty {
            SectionTitle("Recent changes").padding(.top, 16)
            VStack(alignment: .leading, spacing: 16) {
                ForEach(model.alerts) { a in
                    if a.id != model.alerts.first?.id { Hairline() }
                    VStack(alignment: .leading, spacing: 4) {
                        Text(a.keyword.keyword).font(.body.weight(.semibold)).foregroundStyle(Theme.ink)
                        Text(a.message).font(.callout).foregroundStyle(Theme.ink)
                        Text(a.createdAt, format: .relative(presentation: .named)).font(.subheadline).foregroundStyle(Theme.secondary)
                    }
                    .accessibilityElement(children: .combine)
                }
            }
            .panel()
        }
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
                    NavigationLink(value: k.id) { row(k) }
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

    private func row(_ k: Keyword) -> some View {
        HStack(spacing: 12) {
            VStack(alignment: .leading, spacing: 5) {
                Text(k.keyword).font(.body.weight(.semibold)).foregroundStyle(Theme.ink).lineLimit(2).multilineTextAlignment(.leading)
                HStack(spacing: 8) {
                    Text(k.country.uppercased()).foregroundStyle(Theme.secondary)
                    if k.isBoosted() { Label("Every 3 hours", systemImage: "bolt.fill").foregroundStyle(Theme.accent) }
                }
                .font(.subheadline.weight(.medium)).lineLimit(1)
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

extension Keyword {
    var positionText: String {
        lastPosition.map { "#\($0)" } ?? (lastCheckedAt == nil ? "–" : "\(Config.rankDepth)+")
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
        VStack(alignment: .leading, spacing: 6) {
            Eyebrow("Google position")
            Text(k.positionText).font(.system(size: 88, weight: .semibold)).tracking(-3).monospacedDigit().foregroundStyle(Theme.ink)
                .lineLimit(1).minimumScaleFactor(0.5)
            HStack(spacing: 14) {
                MovementBadge(keyword: k)
                if let before = k.previousPosition, k.lastPosition != nil, before != k.lastPosition { Text("Was #\(before)").monospacedDigit() }
                if let best = k.bestPosition { Text("Best #\(best)").monospacedDigit() }
            }
            .font(.body).foregroundStyle(Theme.secondary)
        }
        .padding(.vertical, 8)

        if model.searchKeyMissing { Notice(icon: "key", text: "Rank checks start once the Serper key is added on the server.") }
        if k.lastPosition == nil, k.lastCheckedAt != nil { Text("Not in Google's top \(Config.rankDepth) right now.").font(.callout).foregroundStyle(Theme.secondary) }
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
            if history.contains(where: { $0.position != nil }) {
                RankChart(checks: history)
            } else {
                Text(loaded ? "Positions are plotted here as Klout checks them." : "Loading…")
                    .font(.callout).foregroundStyle(Theme.secondary)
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

/// Position over time, with #1 at the top. Checks off the list leave a gap.
private struct RankChart: View {
    let checks: [RankCheck]
    @State private var selected: Date?

    private struct Item: Identifiable { let id: Int; let date: Date; let position: Int; let run: Int }
    private var items: [Item] {
        var run = 0
        var out: [Item] = []
        for c in checks {
            if let p = c.position { out.append(Item(id: c.id, date: c.checkedAt, position: p, run: run)) } else { run += 1 }
        }
        return out
    }

    var body: some View {
        let items = items
        // Several checks a day need the time as well as the date.
        let short = zip(items, items.dropFirst()).contains { Calendar.current.isDate($0.date, inSameDayAs: $1.date) }
        let worst = max(items.map(\.position).max() ?? 10, 10)
        let picked = selected.flatMap { s in items.min { abs($0.date.timeIntervalSince(s)) < abs($1.date.timeIntervalSince(s)) } }
        VStack(alignment: .leading, spacing: 8) {
            Text(picked.map { "\($0.date.formatted(short ? .dateTime.day().month(.abbreviated).hour().minute() : .dateTime.day().month(.abbreviated))): #\($0.position)" } ?? "Higher is better")
                .font(.subheadline).monospacedDigit().foregroundStyle(Theme.secondary)
            Chart {
                ForEach(items) { i in
                    // Negated so that #1 sits at the top.
                    LineMark(x: .value("Day", i.date), y: .value("Position", -i.position), series: .value("Run", i.run))
                        .foregroundStyle(Theme.accent).lineStyle(StrokeStyle(lineWidth: 3, lineCap: .round, lineJoin: .round))
                    if items.count <= 14 || picked?.id == i.id {
                        PointMark(x: .value("Day", i.date), y: .value("Position", -i.position)).foregroundStyle(Theme.accent).symbolSize(90)
                    }
                }
            }
            .chartYScale(domain: Double(-worst) * 1.05 ... 0)
            .chartXSelection(value: $selected)
            .chartYAxis {
                AxisMarks(values: worst <= 10 ? [-1, -5, -10] : worst <= 30 ? [-1, -10, -20, -30] : [-1, -25, -50, -75, -100]) { v in
                    AxisGridLine(stroke: StrokeStyle(lineWidth: 0.5)).foregroundStyle(Theme.hairline)
                    AxisValueLabel { if let n = v.as(Int.self) { Text("#\(-n)").font(.footnote).foregroundStyle(Theme.secondary) } }
                }
            }
            .chartXAxis {
                AxisMarks(preset: .aligned, values: .automatic(desiredCount: 3)) { _ in
                    AxisValueLabel(format: .dateTime.day().month(.abbreviated)).font(.footnote).foregroundStyle(Theme.secondary)
                }
            }
            .frame(height: 220)
        }
    }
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

    private var site: Site? { model.sites.first { $0.id == siteID } }
    private var domain: String? { site?.domain.flatMap(Host.normalize) }
    private var trimmed: String { keyword.trimmingCharacters(in: .whitespacesAndNewlines) }

    var body: some View {
        FormSheet(eyebrow: "New keyword", title: "What do people search for?", action: "Start tracking",
                  enabled: !trimmed.isEmpty && trimmed.count <= 120 && domain != nil, busy: busy, submit: save) {
            GlassField(label: "Keyword", prompt: "xtube", text: $keyword, id: "keyword")
                .textInputAutocapitalization(.never).submitLabel(.done)
            VStack(alignment: .leading, spacing: 6) {
                Toggle(isOn: $boost) { Text("Check every 3 hours").font(.title3.weight(.semibold)).foregroundStyle(Theme.ink) }
                    .toggleStyle(RowToggle()).accessibilityIdentifier("boostNew")
                Text("For newly launched sites. Runs for 72 hours, then goes back to once a day. Uses about 50 to 120 Serper credits a day.")
                    .font(.callout).foregroundStyle(Theme.secondary)
            }
            .panel()
            VStack(spacing: 0) {
                PickRow(label: "Website", options: model.sites.map { (UUID?.some($0.id), $0.name) }, selection: $siteID)
                Hairline()
                PickRow(label: "Country", options: Self.countries, selection: $country)
                Hairline()
                PickRow(label: "Language", options: Self.languages, selection: $language)
            }
            .padding(.horizontal, 20)
            .panel(padding: 0)
            if site != nil, domain == nil { Notice(icon: "globe", text: "This site has no domain. Add one on its page first.") }
            VStack(alignment: .leading, spacing: 6) {
                BigStepper(title: "Alert me when it moves \(threshold) \(threshold == 1 ? "place" : "places") or more", value: $threshold, range: 1...30)
                Text("Small moves happen every day. 3 places keeps the noise down.").font(.callout).foregroundStyle(Theme.secondary)
            }
            .panel()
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
