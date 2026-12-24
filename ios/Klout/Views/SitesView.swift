import SwiftUI

struct SitesView: View {
    @Environment(AppModel.self) private var model
    @State private var adding = false
    @State private var path: [UUID] = []

    var body: some View {
        NavigationStack(path: $path) {
            Screen(refresh: { await model.loadSites() }) {
                CircleButton(icon: "plus", label: "Add website") { adding = true }
            } content: {
                ScreenTitle(eyebrow: "Sites", first: "Your websites")
                ForEach(model.sites) { s in
                    NavigationLink(value: s.id) {
                        HStack(spacing: 14) {
                            VStack(alignment: .leading, spacing: 6) {
                                Text(s.name).font(.title3.weight(.semibold)).foregroundStyle(Theme.ink).lineLimit(1)
                                if let d = s.domain, d != s.name { Text(d).font(.callout).foregroundStyle(Theme.secondary).lineLimit(1) }
                                SiteStatus(site: s)
                            }
                            Spacer(minLength: 0)
                            Image(systemName: "chevron.right").font(.body.weight(.semibold)).foregroundStyle(Theme.secondary)
                        }
                        .frame(minHeight: 56)
                        .panel()
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(PressableCard())
                    .accessibilityIdentifier("siteRow")
                }
                Button { adding = true } label: { Label("Add another website", systemImage: "plus") }
                    .buttonStyle(PillButton(kind: .secondary)).padding(.top, 4)
            }
            .navigationDestination(for: UUID.self) { SiteView(id: $0) }
            .task { await model.loadSites() }
            .sheet(isPresented: $adding) { AddSiteSheet() }
            // A site that was just added opens on its tracking snippet.
            .onChange(of: model.openSite, initial: true) { _, id in
                guard let id else { return }
                path = [id]
                model.openSite = nil
            }
        }
    }
}

struct SiteStatus: View {
    let site: Site
    var body: some View {
        let recent = site.lastEventAt.map { Date().timeIntervalSince($0) < 86_400 } ?? false
        HStack(spacing: 10) {
            Circle().fill(recent ? Theme.accent : Color.white.opacity(0.35)).frame(width: 10, height: 10)
            Text(site.lastEventAt.map { "Last visit \($0.formatted(.relative(presentation: .named)))" } ?? "Waiting for the first visit")
                .font(.callout).foregroundStyle(Theme.secondary)
        }
    }
}

struct SiteView: View {
    let id: UUID
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var goals: [Goal] = []
    @State private var sheet: Sheet?
    @State private var confirming: Confirm?
    @State private var secret: String?
    @State private var checking = false
    @State private var error: String?

    private enum Sheet: Identifiable { case edit, goal, follow; var id: Self { self } }
    private enum Confirm { case delete, secret }

    var body: some View {
        ScrollView {
            if let s = model.sites.first(where: { $0.id == id }) {
                VStack(alignment: .leading, spacing: 16) { content(s) }.padding(Theme.gutter)
            }
        }
        .detailPage(model.sites.first { $0.id == id }?.name ?? "Website")
        .toolbar { Button("Edit") { sheet = .edit }.font(.body.weight(.semibold)).frame(minWidth: 44, minHeight: 44) }
        .task { await loadGoals() }
        .task { await model.loadTerms() }
        .sheet(item: $sheet) { which in
            switch which {
            case .edit: AddSiteSheet(editing: model.sites.first { $0.id == id })
            case .goal: AddGoalSheet(siteID: id) { await loadGoals() }
            case .follow: FollowSheet(siteID: id)
            }
        }
        .errorAlert($error)
    }

    private func loadGoals() async {
        do {
            goals = try await Backend.shared.select("klout_goals", [
                "select": "id,name,klout_goal_rules(match_type,operator,value)", "site_id": "eq.\(id.uuidString.lowercased())", "order": "created_at.asc",
            ])
        } catch { if !Task.isCancelled { self.error = AppModel.text(error) } }
    }

    @ViewBuilder private func content(_ s: Site) -> some View {
        VStack(alignment: .leading, spacing: 16) {
            SiteStatus(site: s)
            if let key = s.trackingKey {
                Headline(first: s.lastEventAt == nil ? "Paste this into your site" : "Tracking snippet")
                Text("It goes inside the <head> of every page. Then open your site and check for a visit.")
                    .font(.body).foregroundStyle(Theme.secondary)
                CodeBlock(text: Snippet.html(key: key), primary: s.lastEventAt == nil)
            }
            Button(checking ? "Checking…" : "Check for visits") {
                checking = true
                Task { await model.loadSites(); checking = false }
            }
            .buttonStyle(PillButton(kind: .secondary)).disabled(checking)
        }
        .panel()

        VStack(alignment: .leading, spacing: 12) {
            SectionTitle("Goals")
            Text("Count visits to a page like /thank-you, or a custom event.").font(.callout).foregroundStyle(Theme.secondary)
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
        .panel()

        VStack(alignment: .leading, spacing: 12) {
            SectionTitle("Posts on X")
            Text("Klout looks for these phrases every hour and puts the posts on your chart.").font(.callout).foregroundStyle(Theme.secondary)
            ForEach(model.terms.filter { $0.siteId == id }) { t in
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
        .panel()

        VStack(alignment: .leading, spacing: 12) {
            SectionTitle("Sales")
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
        .panel()
        .confirmationDialog("Create a new secret?", isPresented: isConfirming(.secret), titleVisibility: .visible) {
            Button("Create secret") {
                Task { do { secret = try await Backend.shared.newRevenueSecret(site: id) } catch { self.error = AppModel.text(error) } }
            }
        } message: { Text("Any secret you made earlier stops working.") }

        Button("Delete website", role: .destructive) { confirming = .delete }
            .buttonStyle(PillButton(kind: .danger)).padding(.top, 8)
            .confirmationDialog("Delete \(s.name)?", isPresented: isConfirming(.delete), titleVisibility: .visible) {
                Button("Delete website", role: .destructive) {
                    Task { do { try await model.deleteSite(id); dismiss() } catch { self.error = AppModel.text(error) } }
                }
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
    var editing: Site?
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @AppStorage("tab") private var tab = AppTab.overview.rawValue
    @State private var domain = ""
    @State private var name = ""
    @State private var currency = Locale.current.currency?.identifier ?? "USD"
    @State private var busy = false
    @State private var error: String?

    private static let currencies: [(value: String, label: String)] = Locale.commonISOCurrencyCodes
        .map { ($0, "\($0)  \(Locale.current.localizedString(forCurrencyCode: $0) ?? "")") }
    private var host: String? { Host.normalize(domain) }

    var body: some View {
        FormSheet(eyebrow: editing == nil ? "New website" : "Website", title: editing == nil ? "What's your domain?" : "Edit website",
                  detail: "Visits count from this domain and its subdomains.",
                  action: editing == nil ? "Add website" : "Save changes", enabled: host != nil, busy: busy, submit: save) {
            GlassField(label: "Domain", prompt: "xtube.fit", text: $domain, id: "domain")
                .keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled()
                .submitLabel(.done).onSubmit { if editing == nil { save() } }
            GlassField(label: "Name, optional", prompt: "Shown in the app", text: $name, id: "siteName")
            PickRow(label: "Currency", options: Self.currencies, selection: $currency)
                .padding(.horizontal, 20).panel(padding: 0)
        }
        .onAppear {
            if let editing, domain.isEmpty { (domain, name, currency) = (editing.domain ?? "", editing.name, editing.currency) }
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
                if let editing {
                    try await model.updateSite(editing.id, name: title.isEmpty ? host : title, host: host, currency: currency)
                } else {
                    model.openSite = try await model.addSite(name: title.isEmpty ? host : title, host: host, currency: currency)
                    tab = AppTab.sites.rawValue
                }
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
        FormSheet(eyebrow: "New goal", title: "What should count?", action: "Add goal", enabled: !target.isEmpty && !title.isEmpty, busy: busy, submit: save) {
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
