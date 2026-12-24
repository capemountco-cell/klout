import Charts
import SwiftUI

struct RankingsView: View {
    @Environment(AppModel.self) private var model
    @State private var adding = false

    var body: some View {
        NavigationStack {
            Group {
                if model.sites.isEmpty {
                    NoSitesView(title: "Track your Google rank", detail: "Add a website first, then the keywords you want to be found for.")
                } else if model.keywords.isEmpty, model.rankingsLoaded {
                    ContentUnavailableView {
                        Label("Track your Google rank", systemImage: "list.number")
                    } description: {
                        Text("Pick a keyword and Klout checks your position every day, or every 3 hours for a new launch, then tells you when it moves.")
                    } actions: {
                        Button("Add a keyword") { adding = true }.buttonStyle(.borderedProminent).controlSize(.large)
                    }
                } else {
                    list
                }
            }
            .background(Theme.background)
            .navigationTitle("Rankings")
            .toolbar {
                if !model.sites.isEmpty {
                    Button { adding = true } label: { Label("Add keyword", systemImage: "plus") }
                }
            }
            .navigationDestination(for: Keyword.ID.self) { KeywordView(id: $0) }
            .sheet(isPresented: $adding) { AddKeywordSheet() }
            .task { await model.loadRankings() }
            .onReceive(NotificationCenter.default.publisher(for: NotificationHandler.opened)) { _ in Task { await model.loadRankings() } }
        }
    }

    private var list: some View {
        List {
            if model.searchKeyMissing {
                Notice(icon: "key", text: "Rank checks start once the Serper key is added on the server.")
                    .listRowInsets(EdgeInsets()).listRowBackground(Color.clear)
            }
            if let error = model.rankingsError {
                Notice(icon: "exclamationmark.triangle", text: error).listRowInsets(EdgeInsets()).listRowBackground(Color.clear)
            }
            Section {
                if model.keywords.isEmpty { ProgressView().frame(maxWidth: .infinity) }
                ForEach(model.keywords) { k in
                    NavigationLink(value: k.id) { row(k) }.listRowBackground(Theme.card)
                }
            }
            if !model.alerts.isEmpty {
                Section("Recent changes") {
                    ForEach(model.alerts) { a in
                        VStack(alignment: .leading, spacing: 2) {
                            Text(a.keyword.keyword).font(.subheadline.weight(.medium)).foregroundStyle(Theme.ink)
                            Text(a.message).font(.subheadline).foregroundStyle(Theme.ink)
                            Text(a.createdAt, format: .relative(presentation: .named)).font(.caption).foregroundStyle(Theme.secondary)
                        }
                        .listRowBackground(Theme.card)
                    }
                }
            }
        }
        .scrollContentBackground(.hidden)
        .refreshable { await model.loadRankings() }
    }

    private func row(_ k: Keyword) -> some View {
        HStack(spacing: 12) {
            VStack(alignment: .leading, spacing: 2) {
                Text(k.keyword).font(.body.weight(.medium)).foregroundStyle(Theme.ink)
                Text("\(k.domain) · \(k.country.uppercased())\(k.isBoosted() ? " · every 3 hours" : "")").font(.footnote).foregroundStyle(Theme.secondary)
            }
            Spacer()
            if model.checking.contains(k.id) {
                ProgressView()
            } else {
                VStack(alignment: .trailing, spacing: 2) {
                    Text(k.positionText).font(.title3.weight(.semibold)).monospacedDigit().foregroundStyle(Theme.ink)
                    ChangeLabel(keyword: k)
                }
            }
        }
        .frame(minHeight: 48)
        .accessibilityElement(children: .combine)
    }
}

extension Keyword {
    var positionText: String {
        lastPosition.map { "#\($0)" } ?? (lastCheckedAt == nil ? "–" : "\(Config.rankDepth)+")
    }
}

struct ChangeLabel: View {
    let keyword: Keyword
    var body: some View {
        Group {
            if let c = keyword.change, c != 0 {
                Label("\(abs(c))", systemImage: c > 0 ? "arrow.up" : "arrow.down")
                    .labelStyle(.titleAndIcon)
                    .foregroundStyle(c > 0 ? Theme.accent : Theme.negative)
                    .accessibilityLabel(c > 0 ? "Up \(c)" : "Down \(-c)")
            } else {
                Text(keyword.lastCheckedAt == nil ? "Not checked yet" : keyword.change == 0 ? "No change" : "").foregroundStyle(Theme.secondary)
            }
        }
        .font(.caption.weight(.medium)).monospacedDigit()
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
                VStack(alignment: .leading, spacing: 16) { content(k) }.padding(16)
            }
        }
        .background(Theme.background)
        .navigationTitle(model.keywords.first { $0.id == id }?.keyword ?? "Keyword")
        .navigationBarTitleDisplayMode(.inline)
        .task(id: model.keywords.first { $0.id == id }?.lastCheckedAt) {
            do { history = try await Backend.shared.history(id); loaded = true } catch {
                if !Task.isCancelled { self.error = AppModel.text(error) }
            }
        }
        .errorAlert($error)
    }

    @ViewBuilder private func content(_ k: Keyword) -> some View {
        HStack(alignment: .firstTextBaseline) {
            VStack(alignment: .leading, spacing: 4) {
                Text(k.positionText).font(.system(size: 48, weight: .semibold)).monospacedDigit().foregroundStyle(Theme.ink)
                Text(k.lastPosition == nil && k.lastCheckedAt != nil ? "Not in Google's top \(Config.rankDepth)" : "Google position")
                    .font(.subheadline).foregroundStyle(Theme.secondary)
            }
            Spacer()
            VStack(alignment: .trailing, spacing: 4) {
                ChangeLabel(keyword: k)
                if let best = k.bestPosition { Text("Best #\(best)").font(.footnote).monospacedDigit().foregroundStyle(Theme.secondary) }
            }
        }
        .card()

        if model.searchKeyMissing { Notice(icon: "key", text: "Rank checks start once the Serper key is added on the server.") }
        if let e = k.lastError { Notice(icon: "exclamationmark.triangle", text: "The last check failed: \(e). Klout will try again within the hour.") }

        VStack(alignment: .leading, spacing: 12) {
            SectionTitle("History")
            if history.contains(where: { $0.position != nil }) {
                RankChart(checks: history)
            } else {
                Text(loaded ? "Positions are plotted here as Klout checks them." : "Loading…")
                    .font(.subheadline).foregroundStyle(Theme.secondary)
            }
        }
        .card()

        VStack(alignment: .leading, spacing: 6) {
            Toggle(isOn: Binding(get: { k.isBoosted() }, set: { on in
                boosting = true
                Task {
                    defer { boosting = false }
                    do { try await model.setBoost(id, on) } catch { self.error = AppModel.text(error) }
                }
            })) {
                Text("Check every 3 hours").fontWeight(.medium).foregroundStyle(Theme.ink)
            }
            .frame(minHeight: 44).disabled(boosting).accessibilityIdentifier("boost")
            Text(k.isBoosted() ? "Until \(k.boostUntil!.formatted(.dateTime.weekday(.wide).hour().minute())), then once a day."
                               : "For newly launched sites. Runs for 72 hours, then goes back to once a day.")
                .font(.footnote).foregroundStyle(Theme.secondary)
            Text("Uses up to 80 Serper credits a day.").font(.footnote).foregroundStyle(Theme.secondary)
        }
        .card()

        VStack(alignment: .leading, spacing: 0) {
            line("Website", k.domain)
            Divider()
            line("Country", Locale.current.localizedString(forRegionCode: k.country.uppercased()) ?? k.country.uppercased())
            Divider()
            line("Language", Locale.current.localizedString(forLanguageCode: k.language) ?? k.language)
            Divider()
            line("Last checked", k.lastCheckedAt?.formatted(.relative(presentation: .named)) ?? "Not yet")
            if let link = k.lastUrl.flatMap(URL.init), ["http", "https"].contains(link.scheme) {
                Divider()
                Link(destination: link) {
                    HStack { Text("Open ranking page"); Spacer(); Image(systemName: "arrow.up.right") }.frame(minHeight: 48)
                }
            }
            Divider()
            Stepper(value: Binding(get: { k.alertThreshold }, set: { v in
                Task { do { try await model.setThreshold(id, v) } catch { self.error = AppModel.text(error) } }
            }), in: 1...30) {
                Text("Alert me at \(k.alertThreshold) \(k.alertThreshold == 1 ? "place" : "places")").foregroundStyle(Theme.ink)
            }
            .frame(minHeight: 48)
        }
        .card(padding: 14)
        Text("You're also told when this keyword enters or leaves the top 10, or the top \(Config.rankDepth).")
            .font(.footnote).foregroundStyle(Theme.secondary)

        Button(model.checking.contains(id) ? "Checking Google…" : "Check now") { Task { await model.check(id) } }
            .buttonStyle(PrimaryButton())
            .disabled(model.checking.contains(id) || k.lastCheckedAt.map { Date().timeIntervalSince($0) < 15 * 60 } == true)

        Button("Stop tracking", role: .destructive) { confirming = true }
            .frame(maxWidth: .infinity, minHeight: 44)
            .confirmationDialog("Stop tracking “\(k.keyword)”?", isPresented: $confirming, titleVisibility: .visible) {
                Button("Stop tracking", role: .destructive) {
                    Task { do { try await model.deleteKeyword(id); dismiss() } catch { self.error = AppModel.text(error) } }
                }
            } message: { Text("Its history is deleted too.") }
    }

    private func line(_ label: String, _ value: String) -> some View {
        HStack {
            Text(label).foregroundStyle(Theme.secondary)
            Spacer()
            Text(value).foregroundStyle(Theme.ink).multilineTextAlignment(.trailing)
        }
        .frame(minHeight: 48)
        .accessibilityElement(children: .combine)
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
                        .foregroundStyle(Theme.accent).lineStyle(StrokeStyle(lineWidth: 2, lineCap: .round, lineJoin: .round))
                    if items.count <= 14 || picked?.id == i.id {
                        PointMark(x: .value("Day", i.date), y: .value("Position", -i.position)).foregroundStyle(Theme.accent).symbolSize(50)
                    }
                }
            }
            .chartYScale(domain: Double(-worst) * 1.05 ... 0)
            .chartXSelection(value: $selected)
            .chartYAxis {
                AxisMarks(values: worst <= 10 ? [-1, -5, -10] : worst <= 30 ? [-1, -10, -20, -30] : [-1, -25, -50, -75, -100]) { v in
                    AxisGridLine(stroke: StrokeStyle(lineWidth: 0.5)).foregroundStyle(Theme.hairline)
                    AxisValueLabel { if let n = v.as(Int.self) { Text("#\(-n)").foregroundStyle(Theme.secondary) } }
                }
            }
            .chartXAxis {
                AxisMarks(preset: .aligned, values: .automatic(desiredCount: 3)) { _ in
                    AxisValueLabel(format: .dateTime.day().month(.abbreviated)).foregroundStyle(Theme.secondary)
                }
            }
            .frame(height: 180)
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

    private static let countries: [(code: String, name: String)] = Locale.Region.isoRegions
        .filter { $0.identifier.count == 2 && $0.subRegions.isEmpty }
        .compactMap { r in Locale.current.localizedString(forRegionCode: r.identifier).map { (r.identifier.lowercased(), $0) } }
        .sorted { $0.name.localizedCompare($1.name) == .orderedAscending }
    private static let languages = ["ar", "da", "de", "en", "es", "fi", "fr", "hi", "id", "it", "ja", "ko", "nl", "no", "pl", "pt", "ru", "sv", "th", "tr", "uk", "vi", "zh"]

    private var site: Site? { model.sites.first { $0.id == siteID } }
    private var domain: String? { site?.domain.flatMap(Host.normalize) }
    private var trimmed: String { keyword.trimmingCharacters(in: .whitespacesAndNewlines) }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    TextField("Keyword, e.g. xtube", text: $keyword)
                        .textInputAutocapitalization(.never).submitLabel(.done).accessibilityIdentifier("keyword")
                    Picker("Website", selection: $siteID) {
                        ForEach(model.sites) { Text($0.name).tag(UUID?.some($0.id)) }
                    }
                } footer: {
                    if site != nil, domain == nil { Text("This site has no domain. Add one on its page first.") }
                }
                Section("Search from") {
                    Picker("Country", selection: $country) { ForEach(Self.countries, id: \.code) { Text($0.name).tag($0.code) } }
                        .pickerStyle(.navigationLink)
                    Picker("Language", selection: $language) {
                        ForEach(Self.languages, id: \.self) { Text(Locale.current.localizedString(forLanguageCode: $0) ?? $0).tag($0) }
                    }
                }
                Section {
                    Stepper("Alert me at \(threshold) \(threshold == 1 ? "place" : "places")", value: $threshold, in: 1...30)
                } footer: { Text("Small moves happen every day. 3 places keeps the noise down.") }
                Section {
                    Toggle("Check every 3 hours", isOn: $boost).accessibilityIdentifier("boostNew")
                } footer: { Text("For newly launched sites. Runs for 72 hours, then goes back to once a day. Uses up to 80 Serper credits a day.") }
            }
            .navigationTitle("Add keyword").navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Add") { save() }.disabled(busy || trimmed.isEmpty || trimmed.count > 120 || domain == nil)
                }
            }
            .onAppear {
                siteID = siteID ?? model.siteID ?? model.sites.first?.id
                if !Self.languages.contains(language) { language = "en" }
                if !Self.countries.contains(where: { $0.code == country }) { country = "us" }
            }
            .errorAlert($error)
            .interactiveDismissDisabled(busy)
        }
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
