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
            Screen(refresh: { await model.loadSites(); await model.loadOverview(); await model.loadRankings() }) {
                Headline("Your sites")
            } actions: {
                CircleButton(icon: "gearshape", label: "Settings") { sheet = .settings }
                CircleButton(icon: "plus", label: "Add website") { sheet = .add }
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
                    if model.siteID == nil { await model.loadOverview() }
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
            .onChange(of: model.homeTaps) { _, _ in path = [] }
            // A site that was just added opens on the code to paste.
            .onChange(of: model.openSite, initial: true) { _, id in
                guard let id else { return }
                path = [.site(id)]
                model.openSite = nil
            }
        }
    }

    @ViewBuilder private var content: some View {
        @Bindable var model = model
        if let a = model.alerts.first, a.createdAt.timeIntervalSinceNow > -48 * 3600 {
            AlertLink(alert: a) { AlertRow(alert: a, chevron: true).panel(padding: 0) }.accessibilityIdentifier("latest")
        }
        if let error = model.overviewError { Notice(icon: "wifi.exclamationmark", text: error) }
        let row = typeSize.isAccessibilitySize ? AnyLayout(VStackLayout(alignment: .leading, spacing: 14)) : AnyLayout(HStackLayout(alignment: .top, spacing: 8))
        row {
            figure("Visitors", all.map { Format.count($0.current.visitors) }, all.flatMap { $0.current.change(.visitors, from: $0.previous) })
            figure("Revenue", all.map { Format.money(minor: Double($0.current.revenueMinor), currency: $0.currency, compact: true) }, all.flatMap { $0.current.change(.revenue, from: $0.previous) })
            figure("Online now", model.siteID == nil ? model.online.map(Format.count) : nil, nil)
        }
        .panel(padding: 16)
        HStack {
            SectionTitle("Last \(model.period.rawValue) days")
            Spacer(minLength: 8)
            Menu {
                Picker("Period", selection: $model.period) { ForEach(Period.allCases, id: \.self) { Text("Last \($0.rawValue) days").tag($0) } }
            } label: {
                HStack(spacing: 6) { Text("Change"); Image(systemName: "chevron.down").font(.footnote.weight(.semibold)) }
                    .font(.body).foregroundStyle(Theme.ink).frame(minWidth: 44, minHeight: Theme.tap).contentShape(Rectangle())
            }
            .accessibilityLabel("Change period")
        }
        .padding(.vertical, -8)
        ForEach(model.sites) { s in
            NavigationLink(value: Route.site(s.id)) { SiteCard(site: s, figures: figures(s)) }
                .buttonStyle(PressableCard()).accessibilityIdentifier("siteRow")
        }
        if let all, all.mixedCurrency {
            Text("Total revenue covers only your \(all.currency) sites.").font(.subheadline).foregroundStyle(Theme.secondary)
        }
    }

    private func figures(_ s: Site) -> SiteFigures? {
        guard let all else { return nil }
        if let each = all.sites { return each.first { $0.siteId == s.id } }
        return model.sites.count == 1 ? SiteFigures(siteId: s.id, points: all.points, current: all.current, previous: all.previous) : nil
    }

    private func figure(_ label: String, _ value: String?, _ change: Double?) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(label).font(.subheadline).foregroundStyle(Theme.secondary)
            Text(value ?? "–").font(.title3.weight(.semibold)).foregroundStyle(Theme.ink)
            if let change {
                Text(Format.change(change)).font(.subheadline.weight(.semibold)).foregroundStyle(change > 0 ? Theme.positive : change < 0 ? Theme.negative : Theme.secondary)
            }
        }
        .monospacedDigit().oneLine()
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
    }
}

/// When the last visit was, in the fewest words.
struct SiteStatus: View {
    let site: Site
    var body: some View {
        let ago = site.lastEventAt.map { Date().timeIntervalSince($0) }
        HStack(spacing: 7) {
            Circle().fill(ago.map { $0 < 300 } == true ? Theme.positive : Color.white.opacity(0.35)).frame(width: 8, height: 8)
            Text(ago.map { $0 < 300 ? "Online now" : "Last visit \(site.lastEventAt!.formatted(.relative(presentation: .named)))" } ?? "Waiting for the first visit")
                .font(.subheadline).foregroundStyle(Theme.secondary).oneLine()
        }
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
                .padding(.horizontal, Theme.gutter).padding(.top, 12).padding(.bottom, 24)
            }
        }
        .id(part)
        .refreshable { await model.loadSites(); await model.loadOverview(); await model.loadRankings() }
        .safeAreaInset(edge: .top, spacing: 0) {
            HStack(spacing: 4) {
                ForEach(Part.allCases, id: \.self) { p in
                    let on = p == part
                    Button { part = p } label: {
                        HStack(spacing: 6) {
                            if p == .live, let online {
                                Circle().fill(Theme.positive).frame(width: 8, height: 8)
                                Text("\(Format.count(online)) live")
                            } else { Text(p.title) }
                        }
                        .font(.subheadline.weight(.semibold)).monospacedDigit().foregroundStyle(on ? Color.black : Color.white.opacity(0.8)).oneLine()
                        .frame(maxWidth: .infinity, minHeight: 44)
                        .background(on ? Color.white : .clear, in: Capsule())
                        .contentShape(Capsule())
                    }
                    .buttonStyle(PressableCard())
                    .accessibilityAddTraits(on ? .isSelected : [])
                    .accessibilityIdentifier("part-\(p.rawValue)")
                }
            }
            .padding(4).background(Color(rgb: 0x1C1C1E), in: Capsule())
            .sensoryFeedback(.selection, trigger: part)
            .padding(.horizontal, Theme.gutter).padding(.vertical, 8)
            .background(Color.black)
        }
        .safeAreaInset(edge: .bottom, spacing: 0) { FloatingBar() }
        .detailPage(site?.name ?? "Website")
        .toolbar {
            if let site {
                Button("Edit") { editing = site }.font(.body.weight(.semibold)).frame(minWidth: 44, minHeight: 44).accessibilityIdentifier("editSite")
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
        VStack(alignment: .leading, spacing: 16) {
            if let key = site.trackingKey {
                Headline("Paste this into your site")
                Text("It goes inside the <head> of every page. You can find it again under Edit.").font(.body).foregroundStyle(Theme.secondary)
                CodeBlock(text: Snippet.html(key: key), primary: true)
                SendCode(site: site, key: key)
            }
            HStack(spacing: 14) {
                ProgressView().tint(.white)
                VStack(alignment: .leading, spacing: 4) {
                    Text("Waiting for your first visit").font(.body.weight(.semibold)).foregroundStyle(Theme.ink)
                    Text("Open \(site.domain ?? "your site") once the code is in.").font(.callout).foregroundStyle(Theme.secondary)
                }
            }
            .panel(padding: 16).accessibilityElement(children: .combine)
        }
    }
}

private struct SendCode: View {
    let site: Site
    let key: String
    var body: some View {
        ShareLink(item: "Please add this inside the <head> of every page on \(site.domain ?? site.name):\n\n\(Snippet.html(key: key))") { Text("Send to my developer") }
            .buttonStyle(PillButton(kind: .secondary))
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
        FormSheet(title: "Edit website", detail: "Visits count from this domain and its subdomains.",
                  action: "Save changes", enabled: host != nil && changed, busy: busy, submit: save) {
            GlassField(label: "Domain", prompt: "xtube.fit", text: $domain, id: "domain")
                .keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled().submitLabel(.done)
            VStack(alignment: .leading, spacing: 12) { content(site) }
        }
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
        Fold(title: "Name and currency", detail: "\(title.isEmpty ? s.name : title), \(currency)", id: "moreOptions") {
            GlassField(label: "Name", prompt: "Shown in the app", text: $name, id: "siteName")
            PickRow(label: "Currency", options: AddSiteSheet.currencies, selection: $currency)
        }
        if let key = s.trackingKey {
            Fold(title: "Your code", detail: s.lastEventAt.map { "Working, last visit \($0.formatted(.relative(presentation: .named)))" } ?? "Waiting for the first visit", id: "fold-code") {
                Text("It goes inside the <head> of every page.").font(.callout).foregroundStyle(Theme.secondary)
                CodeBlock(text: Snippet.html(key: key))
                SendCode(site: s, key: key)
            }
        }

        let terms = model.terms.filter { $0.siteId == id }
        Fold(title: "Goals", detail: goals.isEmpty ? "Count visits to a page like /thank-you" : goals.map(\.name).joined(separator: ", "), id: "fold-goals") {
            ForEach(goals) { g in
                Hairline()
                HStack(spacing: 12) {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(g.name).font(.body.weight(.medium)).foregroundStyle(Theme.ink)
                        if let r = g.rules.first {
                            Text("\(r.matchType == "event" ? "Event" : "Page") \(r.op.replacingOccurrences(of: "_", with: " ")) \(r.value)")
                                .font(.callout).foregroundStyle(Theme.secondary)
                        }
                    }
                    Spacer(minLength: 0)
                    CircleButton(icon: "trash", label: "Delete goal \(g.name)", tint: Theme.negative) {
                        Task { do { try await Backend.shared.delete("klout_goals", id: g.id); await loadGoals() } catch { self.error = AppModel.text(error) } }
                    }
                }
            }
            Button { sheet = .goal } label: { Label("Add a goal", systemImage: "plus") }.buttonStyle(PillButton(kind: .secondary)).padding(.top, 4)
        }
        Fold(title: "Posts on X", detail: terms.isEmpty ? "See who's posting about you" : "Following " + terms.map(\.term).joined(separator: ", "), id: "fold-posts") {
            ForEach(terms) { t in
                Hairline()
                HStack(spacing: 12) {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(t.term).font(.body.weight(.medium)).foregroundStyle(Theme.ink)
                        Text(model.searching.contains(t.id) ? "Searching…" : t.lastError.map { "Couldn't search: \($0)" }
                             ?? t.lastCheckedAt.map { "Searched \($0.formatted(.relative(presentation: .named)))" } ?? "Not searched yet")
                            .font(.callout).foregroundStyle(Theme.secondary)
                    }
                    Spacer(minLength: 0)
                    CircleButton(icon: "trash", label: "Stop following \(t.term)", tint: Theme.negative) {
                        Task { do { try await model.unfollow(t.id) } catch { self.error = AppModel.text(error) } }
                    }
                }
            }
            Button { sheet = .follow } label: { Label("Follow a phrase", systemImage: "plus") }.buttonStyle(PillButton(kind: .secondary)).padding(.top, 4)
        }
        Fold(title: "Sales", detail: "Connect your checkout", id: "fold-sales") {
            Text("Send each sale from your server or checkout webhook. Amounts are in the smallest unit, so 4900 is \(Format.money(minor: 4900, currency: s.currency)).")
                .font(.callout).foregroundStyle(Theme.secondary)
            if let key = s.trackingKey { CodeBlock(text: Snippet.purchase(key: key, currency: s.currency)) }
            if let secret {
                Text("Your secret. Copy it now, it won't be shown again.").font(.body.weight(.semibold)).foregroundStyle(Theme.ink).padding(.top, 4)
                CodeBlock(text: secret, primary: true)
            } else {
                Button("Create a new secret") { confirming = .secret }.buttonStyle(PillButton(kind: .secondary))
            }
        }
        .confirmationDialog("Create a new secret?", isPresented: isConfirming(.secret), titleVisibility: .visible) {
            Button("Create secret") {
                Task { do { secret = try await Backend.shared.newRevenueSecret(site: id) } catch { self.error = AppModel.text(error) } }
            }
        } message: { Text("Any secret you made earlier stops working.") }

        Button("Delete website", role: .destructive) { confirming = .delete }
            .buttonStyle(PillButton(kind: .danger)).padding(.top, 8)
            .confirmationDialog("Delete \(s.name)?", isPresented: isConfirming(.delete), titleVisibility: .visible) {
                Button("Delete website", role: .destructive) { delete() }
            } message: { Text("Its visits, sales, goals and keywords are deleted for good.") }
    }

    private func isConfirming(_ c: Confirm) -> Binding<Bool> {
        Binding(get: { confirming == c }, set: { if !$0 { confirming = nil } })
    }
}

struct CodeBlock: View {
    let text: String
    var primary = false
    @State private var copied = false
    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text(text).font(.subheadline.monospaced()).foregroundStyle(Theme.ink).textSelection(.enabled)
                .frame(maxWidth: .infinity, alignment: .leading).padding(16)
                .background(Color.black.opacity(0.5), in: RoundedRectangle(cornerRadius: 16, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).strokeBorder(Theme.hairline, lineWidth: 1))
            Button {
                UIPasteboard.general.string = text
                copied = true
                Task { try? await Task.sleep(for: .seconds(2)); copied = false }
            } label: { Label(copied ? "Copied" : "Copy", systemImage: copied ? "checkmark" : "doc.on.doc") }
                .buttonStyle(PillButton(kind: primary ? .primary : .secondary))
                .sensoryFeedback(.success, trigger: copied) { _, now in now }
        }
    }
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

    static let currencies: [(value: String, label: String)] = Locale.commonISOCurrencyCodes
        .map { ($0, "\($0)  \(Locale.current.localizedString(forCurrencyCode: $0) ?? "")") }
    private var host: String? { Host.normalize(domain) }

    var body: some View {
        FormSheet(title: "Add a website", detail: "Next, you get one line of code to paste into your site.",
                  action: "Continue", enabled: host != nil, busy: busy, submit: save) {
            GlassField(label: "Domain", prompt: "xtube.fit", text: $domain, id: "domain")
                .keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled()
                .submitLabel(.done).onSubmit { save() }
            Fold(title: "More options", detail: "Name and currency", id: "moreOptions") {
                GlassField(label: "Name", prompt: "Shown in the app", text: $name, id: "siteName")
                PickRow(label: "Currency", options: Self.currencies, selection: $currency)
            }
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
        FormSheet(title: "Add a goal", action: "Add goal", enabled: !target.isEmpty && !title.isEmpty, busy: busy, submit: save) {
            GlassField(label: "Goal name", prompt: "Signed up", text: $name)
            VStack(alignment: .leading, spacing: 10) {
                Eyebrow("Count")
                Chips(options: [("path", "Page visits"), ("event", "Custom events")], selection: $type)
            }
            VStack(alignment: .leading, spacing: 10) {
                Eyebrow(type == "path" ? "When the page" : "When the event")
                Chips(options: [("equals", "Equals"), ("starts_with", "Starts with"), ("contains", "Contains")], selection: $op)
            }
            GlassField(label: type == "path" ? "Page address" : "Event name", prompt: type == "path" ? "/thank-you" : "signup", text: $value)
                .textInputAutocapitalization(.never).autocorrectionDisabled()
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
