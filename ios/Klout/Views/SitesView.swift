import SwiftUI

/// Every site on one screen: what just changed, the totals, then each site.
struct SitesView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dynamicTypeSize) private var typeSize
    @State private var path: [Route] = []
    @State private var sheet: Sheet?
    /// The figures for every site together. Kept apart from the model's, which
    /// belong to whichever site is open.
    @State private var all: Overview?

    private enum Sheet: Identifiable { case add, settings; var id: Self { self } }
    private struct Scope: Equatable { let site: UUID?; let period: Period; let count: Int }

    var body: some View {
        NavigationStack(path: $path) {
            Screen(name: "Sites", refresh: { await model.loadSites(); await model.loadPresence(); await model.loadOverview(); await model.loadRankings() }) {
                Headline("Sites")
                if model.siteID == nil, let online = model.online, online > 0 { LivePill(text: "\(Format.count(online)) online") }
            } actions: {
                IconButton(icon: "slider.horizontal.3", label: "Settings") { sheet = .settings }
                IconButton(icon: "plus", label: "Add website") { sheet = .add }
            } content: { content }
            .navigationDestination(for: Route.self) { route in
                switch route {
                case .site(let id): SitePage(id: id)
                case .keyword(let id): KeywordView(id: id)
                }
            }
            .task(id: Scope(site: model.siteID, period: model.period, count: model.sites.count)) {
                // Again every minute, so new visits show up by themselves.
                while !Task.isCancelled {
                    if model.siteID == nil {
                        async let presence: Void = model.loadPresence()
                        await model.loadOverview()
                        await presence
                    }
                    try? await Task.sleep(for: .seconds(60))
                }
            }
            .task { await model.loadSites() }
            .task { await model.loadRankings() }
            .sheet(item: $sheet) { which in
                switch which {
                case .add: AddSiteSheet()
                case .settings: SettingsView()
                }
            }
            .onChange(of: path, initial: true) { _, now in
                var open: UUID?
                if case .site(let id)? = now.first { open = id }
                if model.siteID != open { model.siteID = open }
            }
            .onChange(of: model.overview?.loadedAt, initial: true) { _, _ in
                if model.siteID == nil, let o = model.overview { all = o }
            }
            .onChange(of: model.period) { _, _ in all = nil }
            // A deleted site's page closes with it.
            .onChange(of: model.sites.map(\.id)) { _, ids in
                if case .site(let id)? = path.first, !ids.contains(id) { path = [] }
            }
            .onChange(of: model.homeTaps[AppTab.sites.rawValue]) { _, _ in path = [] }
            // A site that was just added opens on the code to paste.
            .onChange(of: model.openSite, initial: true) { _, id in
                guard let id else { return }
                path = [.site(id)]
                model.openSite = nil
            }
        }
    }

    @ViewBuilder private var content: some View {
        if let error = model.overviewError { Notice(icon: "wifi.exclamationmark", text: error) }
        if model.sites.isEmpty {
            Text("Add a website to see who visits and who buys. Your keywords are under Rankings.")
                .font(.subheadline).foregroundStyle(Theme.secondary).padding(.horizontal, 4)
            Button("Add your website") { sheet = .add }.buttonStyle(BoxButton())
        } else { cards }
    }

    @ViewBuilder private var cards: some View {
        VStack(spacing: 0) {
            CardHeader(title: "All sites") { PeriodMenu() }
            VStack(alignment: .leading, spacing: 14) {
                let layout = typeSize.isAccessibilitySize ? AnyLayout(VStackLayout(alignment: .leading, spacing: 10)) : AnyLayout(HStackLayout(alignment: .top, spacing: 10))
                layout {
                    figure("Visitors", all.map { Format.count($0.current.visitors) }, all.flatMap { $0.current.change(.visitors, from: $0.previous) })
                    figure("Revenue", all.map { Format.money(minor: Double($0.current.revenueMinor), currency: $0.currency, compact: true) }, all.flatMap { $0.current.change(.revenue, from: $0.previous) })
                }
                Sparkline(values: all?.points.map { Double($0.visitors) } ?? []).frame(height: 72).accessibilityHidden(true)
            }
            .padding(14)
            if let all, all.mixedCurrency { CardFooter { Text("Revenue covers only your \(all.currency) sites.") } }
        }
        .panel(padding: 0)
        if let a = model.alerts.first, a.createdAt.timeIntervalSinceNow > -48 * 3600 {
            AlertLink(alert: a) { LatestChange(alert: a) }.accessibilityIdentifier("latest").panel(padding: 0)
        }
        VStack(spacing: 0) {
            CardHeader(title: "Websites", count: model.sites.count) { Text("Visitors").quiet() }
            VStack(spacing: 0) {
                ForEach(model.sites) { s in
                    NavigationLink(value: Route.site(s.id)) { SiteRow(site: s, figures: figures(s)) }
                        .buttonStyle(RowStyle()).accessibilityIdentifier("siteRow")
                }
            }
            .padding(.vertical, 4)
        }
        .panel(padding: 0)
    }

    private func figures(_ s: Site) -> SiteFigures? {
        guard let all else { return nil }
        if let each = all.sites { return each.first { $0.siteId == s.id } }
        return model.sites.count == 1 ? SiteFigures(siteId: s.id, points: all.points, current: all.current, previous: all.previous) : nil
    }

    private func figure(_ label: String, _ value: String?, _ change: Double?) -> some View {
        VStack(alignment: .leading, spacing: 1) {
            Text(label).quiet()
            HStack(alignment: .firstTextBaseline, spacing: 6) {
                Text(value ?? "–").font(.title2.weight(.medium)).tracking(-0.3).monospacedDigit().foregroundStyle(Theme.ink).oneLine().layoutPriority(1)
                Delta(change: change).oneLine()
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
    }
}

/// The newest ranking change, on one line.
private struct LatestChange: View {
    let alert: RankAlert
    var body: some View {
        HStack(spacing: 10) {
            Tile(icon: alert.isGood ? "arrow.up" : "arrow.down", color: alert.isGood ? Theme.positive : Theme.negative)
            Text("\(Text(alert.keyword.keyword).fontWeight(.medium).foregroundStyle(Theme.ink)) \(alert.short)")
                .font(.subheadline).foregroundStyle(Theme.secondary).lineLimit(1)
            Spacer(minLength: 4)
            Chip(alert.place)
        }
        .cardRow(minHeight: 48)
        .accessibilityElement(children: .combine)
    }
}

/// Everything about one site, in three parts.
struct SitePage: View {
    let id: UUID
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var part = Part.traffic
    @State private var editing: Site?

    enum Part: String, CaseIterable { case traffic, google, live; var title: String { rawValue.capitalized } }

    var body: some View {
        let site = model.sites.first { $0.id == id }
        let online = model.siteID == id ? model.online.flatMap { $0 > 0 ? $0 : nil } : nil
        ScrollView {
            // The figures on hand can still be the last site's for a moment.
            if let site, model.siteID == id {
                Group {
                    switch part {
                    case .traffic: if site.lastEventAt == nil { InstallSteps(site: site) } else { TrafficSection() }
                    case .google: GoogleSection(siteID: id)
                    case .live: LiveSection()
                    }
                }
                .padding(.horizontal, Theme.gutter).padding(.top, 4).padding(.bottom, 16)
            }
        }
        .id(part)
        .refreshable { await model.loadSites(); await model.loadOverview(); await model.loadRankings() }
        .safeAreaInset(edge: .top, spacing: 0) {
            HStack(spacing: 8) {
                Segments(options: Part.allCases.map { .init(value: $0, label: $0.title, id: "part-\($0.rawValue)") }, selection: $part)
                Spacer(minLength: 0)
                if part == .traffic, site?.lastEventAt != nil { PeriodMenu().dynamicTypeSize(...DynamicTypeSize.xxLarge) }
            }
            .padding(.leading, Theme.gutter).padding(.trailing, 16)
            .background(Theme.background)
        }
        .detailPage(site?.name ?? "Website")
        .toolbar {
            ToolbarItem(placement: .principal) {
                HStack(spacing: 8) {
                    Text(site?.name ?? "Website").font(.callout.weight(.semibold)).foregroundStyle(Theme.ink).lineLimit(1).truncationMode(.middle)
                    if let online { LivePill(text: "\(Format.count(online)) live") }
                }
                // The bar doesn't make room when the count arrives later, so hold it from the start.
                .frame(width: 190)
            }
            ToolbarItem(placement: .primaryAction) {
                if let site {
                    Button("Edit") { editing = site }.font(.callout.weight(.medium)).frame(minWidth: 44, minHeight: 44).accessibilityIdentifier("editSite")
                }
            }
        }
        // Leave once the sheet is down, if the site was deleted in it.
        .sheet(item: $editing, onDismiss: { if !model.sites.contains(where: { $0.id == id }) { dismiss() } }) { EditSiteSheet(site: $0) }
        // Until the first visit, look for it without being asked.
        .task(id: site?.lastEventAt == nil) {
            while !Task.isCancelled, let now = model.sites.first(where: { $0.id == id }), now.lastEventAt == nil {
                try? await Task.sleep(for: .seconds(5))
                if !Task.isCancelled { await model.loadSites() }
            }
        }
    }
}

/// The code to paste, in place of the figures until the first visit.
struct InstallSteps: View {
    let site: Site

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            if let key = site.trackingKey {
                VStack(alignment: .leading, spacing: 0) {
                    CardHeader(title: "Paste this into your site")
                    VStack(alignment: .leading, spacing: 10) {
                        CodeBlock(text: Snippet.html(key: key), primary: true) { SendCode(site: site, key: key) }
                    }
                    .padding(14)
                    CardFooter { Text("Goes inside the <head> of every page. It's also under Edit.") }
                }
                .panel(padding: 0)
            }
            HStack(spacing: 12) {
                ProgressView().tint(.white).frame(width: 28)
                VStack(alignment: .leading, spacing: 1) {
                    Text("Waiting for your first visit").font(.subheadline.weight(.medium)).foregroundStyle(Theme.ink)
                    Text("Open \(site.domain ?? "your site") once the code is in.").quiet()
                }
            }
            .panel().accessibilityElement(children: .combine)
        }
    }
}

private struct SendCode: View {
    let site: Site
    let key: String
    var body: some View {
        ShareLink(item: "Please add this inside the <head> of every page on \(site.domain ?? site.name):\n\n\(Snippet.html(key: key))") { Text("Send to my developer") }
            .buttonStyle(BoxButton(kind: .secondary))
    }
}

/// Everything that can be changed about a site: its address, code, goals, posts and sales.
struct EditSiteSheet: View {
    /// As it was when the sheet opened, for the moment after it's deleted.
    private let opened: Site
    private var id: UUID { opened.id }
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var domain: String
    @State private var name: String
    @State private var currency: String
    @State private var busy = false
    @State private var goals: [Goal] = []
    @State private var sheet: Sheet?
    @State private var confirming: Confirm?
    @State private var secret: String?
    @State private var error: String?

    private enum Sheet: Identifiable { case goal, follow; var id: Self { self } }
    private enum Confirm { case delete, secret }

    init(site: Site) {
        opened = site
        _domain = State(initialValue: site.domain ?? "")
        _name = State(initialValue: site.name)
        _currency = State(initialValue: site.currency)
    }

    private var site: Site { model.sites.first { $0.id == id } ?? opened }
    private var host: String? { Host.normalize(domain) }
    private var title: String { String(name.trimmingCharacters(in: .whitespacesAndNewlines).prefix(80)) }
    private var changed: Bool { host != site.domain || title != site.name || currency != site.currency }

    var body: some View {
        FormSheet(title: "Edit website", action: "Save", enabled: host != nil && changed, busy: busy, submit: save) { content(site) }
        .task { await loadGoals() }
        .task { await model.loadTerms() }
        .sheet(item: $sheet) { which in
            switch which {
            case .goal: AddGoalSheet(siteID: id) { await loadGoals() }
            case .follow: FollowSheet(siteID: id)
            }
        }
        .errorAlert($error)
    }

    private func save() {
        guard let host, !busy else { return }
        busy = true
        Task {
            defer { busy = false }
            do { try await model.updateSite(id, name: title.isEmpty ? host : title, host: host, currency: currency); dismiss() } catch { self.error = AppModel.text(error) }
        }
    }

    private func delete() {
        busy = true
        Task {
            defer { busy = false }
            do { try await model.deleteSite(id); dismiss() } catch { self.error = AppModel.text(error) }
        }
    }

    private func loadGoals() async {
        #if DEBUG
        if Demo.on { return }
        #endif
        do {
            goals = try await Backend.shared.select("klout_goals", [
                "select": "id,name,klout_goal_rules(match_type,operator,value)", "site_id": "eq.\(id.uuidString.lowercased())", "order": "created_at.asc",
            ])
        } catch { if !Task.isCancelled { self.error = AppModel.text(error) } }
    }

    @ViewBuilder private func content(_ s: Site) -> some View {
        SiteFields(domain: $domain, name: $name, currency: $currency)
        VStack(spacing: 0) {
            CardHeader(title: "Tracking")
            VStack(spacing: 0) {
                if let key = s.trackingKey { code(s, key) }
                goalRows
                posts
                sales(s)
            }
            .padding(.vertical, 4)
            CardFooter { Text(s.lastEventAt.map { "Last visit \($0.formatted(.relative(presentation: .named)))" } ?? "Waiting for the first visit") }
        }
        .panel(padding: 0)

        Button(role: .destructive) { confirming = .delete } label: { Label("Delete website", systemImage: "trash") }
            .buttonStyle(BoxButton(kind: .danger))
            .confirmationDialog("Delete \(s.name)?", isPresented: isConfirming(.delete), titleVisibility: .visible) {
                Button("Delete website", role: .destructive) { delete() }
            } message: { Text("Its visits, sales, goals and keywords are deleted for good.") }
    }

    private func code(_ s: Site, _ key: String) -> some View {
        Fold(icon: "chevron.left.forwardslash.chevron.right", color: s.lastEventAt == nil ? Theme.warning : Theme.positive, title: "Your code", id: "fold-code") {
            Chip(s.lastEventAt == nil ? "Waiting" : "Working", color: s.lastEventAt == nil ? Theme.warning : Theme.positive)
        } content: {
            Text("It goes inside the <head> of every page.").quiet()
            CodeBlock(text: Snippet.html(key: key)) { SendCode(site: s, key: key) }
        }
    }

    private var goalRows: some View {
        Fold(icon: "flag.fill", color: Theme.people, title: "Goals", id: "fold-goals") {
            Text(goals.isEmpty ? "None yet" : goals.map(\.name).joined(separator: ", ")).quiet().lineLimit(1)
        } content: {
            if goals.isEmpty { Text("Count visits to a page like /thank-you, or your own events.").quiet() }
            ForEach(goals) { g in
                entry(g.name, g.rules.first.map { "\($0.matchType == "event" ? "Event" : "Page") \($0.op.replacingOccurrences(of: "_", with: " ")) \($0.value)" } ?? "", remove: "Delete goal \(g.name)") {
                    try await Backend.shared.delete("klout_goals", id: g.id)
                    await loadGoals()
                }
            }
            Button { sheet = .goal } label: { Label("Add a goal", systemImage: "plus") }.buttonStyle(BoxButton(kind: .secondary))
        }
    }

    private var posts: some View {
        let terms = model.terms.filter { $0.siteId == id }
        return Fold(icon: "bubble.left.fill", title: "Posts on X", id: "fold-posts") {
            Text(terms.isEmpty ? "Not following" : terms.map(\.term).joined(separator: ", ")).quiet().lineLimit(1)
        } content: {
            if terms.isEmpty { Text("See who's posting about you, on your chart.").quiet() }
            ForEach(terms) { t in
                entry(t.term, model.searching.contains(t.id) ? "Searching…" : t.lastError.map { "Couldn't search: \($0)" }
                      ?? t.lastCheckedAt.map { "Searched \($0.formatted(.relative(presentation: .named)))" } ?? "Not searched yet", remove: "Stop following \(t.term)") {
                    try await model.unfollow(t.id)
                }
            }
            Button { sheet = .follow } label: { Label("Follow a phrase", systemImage: "plus") }.buttonStyle(BoxButton(kind: .secondary))
        }
    }

    private func sales(_ s: Site) -> some View {
        Fold(icon: "creditcard.fill", color: Theme.money, title: "Sales", id: "fold-sales") {
            Text("Connect checkout").quiet().lineLimit(1)
        } content: {
            Text("Send each sale from your server or checkout webhook. Amounts are in the smallest unit, so 4900 is \(Format.money(minor: 4900, currency: s.currency)).").quiet()
            if let key = s.trackingKey { CodeBlock(text: Snippet.purchase(key: key, currency: s.currency)) }
            if let secret {
                Text("Your secret. Copy it now, it won't be shown again.").font(.subheadline.weight(.medium)).foregroundStyle(Theme.ink)
                CodeBlock(text: secret, primary: true)
            } else {
                Button("Create a new secret") { confirming = .secret }.buttonStyle(BoxButton(kind: .secondary))
            }
        }
        .confirmationDialog("Create a new secret?", isPresented: isConfirming(.secret), titleVisibility: .visible) {
            Button("Create secret") {
                Task { do { secret = try await Backend.shared.newRevenueSecret(site: id) } catch { self.error = AppModel.text(error) } }
            }
        } message: { Text("Any secret you made earlier stops working.") }
    }

    private func entry(_ name: String, _ detail: String, remove: String, action: @escaping () async throws -> Void) -> some View {
        HStack(spacing: 10) {
            VStack(alignment: .leading, spacing: 1) {
                Text(name).font(.subheadline.weight(.medium)).foregroundStyle(Theme.ink)
                Text(detail).quiet()
            }
            Spacer(minLength: 0)
            IconButton(icon: "trash", label: remove, tint: Theme.negative) {
                Task { do { try await action() } catch { self.error = AppModel.text(error) } }
            }
        }
    }

    private func isConfirming(_ c: Confirm) -> Binding<Bool> {
        Binding(get: { confirming == c }, set: { if !$0 { confirming = nil } })
    }
}

/// A site's address, name and currency.
private struct SiteFields: View {
    @Binding var domain: String
    @Binding var name: String
    @Binding var currency: String

    static let currencies: [(value: String, label: String)] = Locale.commonISOCurrencyCodes
        .map { ($0, "\($0)  \(Locale.current.localizedString(forCurrencyCode: $0) ?? "")") }

    var body: some View {
        VStack(spacing: 0) {
            VStack(spacing: 0) {
                FieldRow(label: "Domain", prompt: "xtube.fit", text: $domain, id: "domain")
                    .keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled().submitLabel(.done)
                FieldRow(label: "Name", prompt: "Shown in the app", text: $name, id: "siteName")
                PickRow(label: "Currency", options: Self.currencies, selection: $currency)
            }
            .padding(.vertical, 6)
            CardFooter { Text("Visits count from this domain and its subdomains.") }
        }
        .panel(padding: 0)
    }
}

struct CodeBlock<Extra: View>: View {
    let text: String
    var primary = false
    /// Beside the copy button.
    @ViewBuilder let extra: Extra
    @State private var copied = false
    var body: some View {
        let shape = RoundedRectangle(cornerRadius: 9, style: .continuous)
        VStack(alignment: .leading, spacing: 6) {
            Text(text).font(.footnote.monospaced()).foregroundStyle(Theme.ink).textSelection(.enabled)
                .frame(maxWidth: .infinity, alignment: .leading).padding(12)
                .background(Theme.well, in: shape)
                .overlay(shape.strokeBorder(Theme.edge, lineWidth: 1).allowsHitTesting(false))
            HStack(spacing: 8) {
                Button {
                    UIPasteboard.general.string = text
                    copied = true
                    Task { try? await Task.sleep(for: .seconds(2)); copied = false }
                } label: { Label(copied ? "Copied" : "Copy", systemImage: copied ? "checkmark" : "doc.on.doc") }
                    .buttonStyle(BoxButton(kind: primary ? .primary : .secondary))
                    .sensoryFeedback(.success, trigger: copied) { _, now in now }
                extra
            }
        }
    }
}

extension CodeBlock where Extra == EmptyView {
    init(text: String, primary: Bool = false) { self.init(text: text, primary: primary) { EmptyView() } }
}

struct AddSiteSheet: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @AppStorage("tab") private var tab = AppTab.sites.rawValue
    @State private var domain = ""
    @State private var name = ""
    @State private var currency = Locale.current.currency?.identifier ?? "USD"
    @State private var busy = false
    @State private var error: String?

    private var host: String? { Host.normalize(domain) }

    var body: some View {
        FormSheet(title: "Add a website", action: "Add", enabled: host != nil, busy: busy, submit: save) {
            SiteFields(domain: $domain, name: $name, currency: $currency).onSubmit { save() }
            Text("Next, you get one line of code to paste into your site.").quiet().padding(.horizontal, 14)
        }
        .errorAlert($error)
    }

    private func save() {
        guard let host, !busy else { return }
        let title = String(name.trimmingCharacters(in: .whitespacesAndNewlines).prefix(80))
        busy = true
        Task {
            defer { busy = false }
            do {
                model.openSite = try await model.addSite(name: title.isEmpty ? host : title, host: host, currency: currency)
                tab = AppTab.sites.rawValue
                dismiss()
            } catch { self.error = AppModel.text(error) }
        }
    }
}

private struct AddGoalSheet: View {
    let siteID: UUID
    let done: () async -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var name = ""
    @State private var type = "path"
    @State private var op = "equals"
    @State private var value = ""
    @State private var busy = false
    @State private var error: String?

    private var title: String { name.trimmingCharacters(in: .whitespaces) }
    private var target: String {
        let v = value.trimmingCharacters(in: .whitespacesAndNewlines)
        return type == "path" && op != "contains" && !v.isEmpty && !v.hasPrefix("/") ? "/" + v : v
    }

    var body: some View {
        FormSheet(title: "Add a goal", action: "Add", enabled: !target.isEmpty && !title.isEmpty, busy: busy, submit: save) {
            VStack(spacing: 0) {
                FieldRow(label: "Goal name", prompt: "Signed up", text: $name)
                PickRow(label: "Count", options: [("path", "Page visits"), ("event", "Custom events")], selection: $type)
                PickRow(label: type == "path" ? "When page" : "When event", options: [("equals", "Equals"), ("starts_with", "Starts with"), ("contains", "Contains")], selection: $op)
                FieldRow(label: type == "path" ? "Address" : "Event name", prompt: type == "path" ? "/thank-you" : "signup", text: $value)
                    .textInputAutocapitalization(.never).autocorrectionDisabled()
            }
            .padding(.vertical, 6)
            .panel(padding: 0)
        }
        .errorAlert($error)
    }

    private func save() {
        busy = true
        Task {
            defer { busy = false }
            do {
                try await Backend.shared.addGoal(site: siteID, name: title, matchType: type, op: op, value: target)
                await done()
                dismiss()
            } catch { self.error = AppModel.text(error) }
        }
    }
}
