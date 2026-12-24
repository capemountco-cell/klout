import SwiftUI

struct SitesView: View {
    @Environment(AppModel.self) private var model
    @State private var adding = false

    var body: some View {
        NavigationStack {
            Group {
                if model.sites.isEmpty {
                    NoSitesView(title: "No websites yet", detail: "Add one to get its tracking snippet.")
                } else {
                    List(model.sites) { s in
                        NavigationLink(value: s.id) {
                            VStack(alignment: .leading, spacing: 4) {
                                Text(s.name).font(.body.weight(.medium)).foregroundStyle(Theme.ink)
                                if let d = s.domain { Text(d).font(.footnote).foregroundStyle(Theme.secondary) }
                                SiteStatus(site: s)
                            }
                            .frame(minHeight: 48)
                        }
                        .listRowBackground(Theme.card)
                    }
                    .scrollContentBackground(.hidden)
                    .refreshable { await model.loadSites() }
                }
            }
            .background(Theme.background)
            .navigationTitle("Sites")
            .toolbar { Button { adding = true } label: { Label("Add website", systemImage: "plus") } }
            .navigationDestination(for: Site.ID.self) { SiteView(id: $0) }
            .sheet(isPresented: $adding) { AddSiteSheet() }
        }
    }
}

struct SiteStatus: View {
    let site: Site
    var body: some View {
        let recent = site.lastEventAt.map { Date().timeIntervalSince($0) < 86_400 } ?? false
        HStack(spacing: 6) {
            Circle().fill(recent ? Theme.accent : Theme.hairline).frame(width: 8, height: 8)
            Text(site.lastEventAt.map { "Last visit \($0.formatted(.relative(presentation: .named)))" } ?? "Waiting for the first visit")
                .font(.footnote).foregroundStyle(Theme.secondary)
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

    private enum Sheet: Identifiable { case edit, goal; var id: Self { self } }
    private enum Confirm { case delete, secret }

    var body: some View {
        ScrollView {
            if let s = model.sites.first(where: { $0.id == id }) {
                VStack(alignment: .leading, spacing: 16) { content(s) }.padding(16)
            }
        }
        .background(Theme.background)
        .navigationTitle(model.sites.first { $0.id == id }?.name ?? "Website")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar { Button("Edit") { sheet = .edit } }
        .task { await loadGoals() }
        .sheet(item: $sheet) { which in
            if which == .edit { AddSiteSheet(editing: model.sites.first { $0.id == id }) } else { AddGoalSheet(siteID: id) { await loadGoals() } }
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
        HStack {
            SiteStatus(site: s)
            Spacer()
            Button(checking ? "Checking…" : "Check") {
                checking = true
                Task { await model.loadSites(); checking = false }
            }
            .font(.subheadline.weight(.medium)).frame(minHeight: 44).disabled(checking)
        }
        .card(padding: 12)

        if let key = s.trackingKey {
            VStack(alignment: .leading, spacing: 12) {
                SectionTitle("Tracking snippet")
                Text("Paste this into the <head> of every page, then open your site and tap Check.")
                    .font(.subheadline).foregroundStyle(Theme.secondary)
                CodeBlock(text: Snippet.html(key: key)).accessibilityIdentifier("snippet")
            }
            .card()
        }

        VStack(alignment: .leading, spacing: 8) {
            HStack {
                SectionTitle("Goals")
                Spacer()
                Button { sheet = .goal } label: { Label("Add goal", systemImage: "plus").font(.subheadline.weight(.medium)) }.frame(minHeight: 44)
            }
            if goals.isEmpty {
                Text("Count visits to a page like /thank-you, or a custom event.").font(.subheadline).foregroundStyle(Theme.secondary)
            }
            ForEach(goals) { g in
                HStack {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(g.name).foregroundStyle(Theme.ink)
                        if let r = g.rules.first {
                            Text("\(r.matchType == "event" ? "Event" : "Page") \(r.op.replacingOccurrences(of: "_", with: " ")) \(r.value)")
                                .font(.footnote).foregroundStyle(Theme.secondary)
                        }
                    }
                    Spacer()
                    Button(role: .destructive) {
                        Task { do { try await Backend.shared.delete("klout_goals", id: g.id); await loadGoals() } catch { self.error = AppModel.text(error) } }
                    } label: { Image(systemName: "trash").frame(width: 44, height: 44) }
                    .accessibilityLabel("Delete goal \(g.name)")
                }
            }
        }
        .card()

        VStack(alignment: .leading, spacing: 12) {
            SectionTitle("Revenue")
            Text("Send each sale from your server or checkout webhook. Amounts are in the smallest unit, so 4900 is \(Format.money(minor: 4900, currency: s.currency)).")
                .font(.subheadline).foregroundStyle(Theme.secondary)
            if let key = s.trackingKey { CodeBlock(text: Snippet.purchase(key: key, currency: s.currency)) }
            if let secret {
                Text("Your secret. Copy it now, it won't be shown again.").font(.subheadline.weight(.medium)).foregroundStyle(Theme.ink)
                CodeBlock(text: secret).accessibilityIdentifier("secret")
            } else {
                Button("Create a new secret") { confirming = .secret }.frame(minHeight: 44)
            }
        }
        .card()
        .confirmationDialog("Create a new secret?", isPresented: isConfirming(.secret), titleVisibility: .visible) {
            Button("Create secret") {
                Task { do { secret = try await Backend.shared.newRevenueSecret(site: id) } catch { self.error = AppModel.text(error) } }
            }
        } message: { Text("Any secret you made earlier stops working.") }

        Button("Delete website", role: .destructive) { confirming = .delete }
            .frame(maxWidth: .infinity, minHeight: 44)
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
    @State private var copied = false
    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(text).font(.footnote.monospaced()).foregroundStyle(Theme.ink).textSelection(.enabled)
                .frame(maxWidth: .infinity, alignment: .leading).padding(12)
            Button {
                UIPasteboard.general.string = text
                copied = true
                Task { try? await Task.sleep(for: .seconds(2)); copied = false }
            } label: {
                Label(copied ? "Copied" : "Copy", systemImage: copied ? "checkmark" : "doc.on.doc")
                    .font(.subheadline.weight(.medium)).frame(maxWidth: .infinity, minHeight: 44)
            }
            .overlay(alignment: .top) { Rectangle().fill(Theme.hairline).frame(height: 0.5) }
        }
        .background(Theme.fill, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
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

    private var host: String? { Host.normalize(domain) }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    TextField("Domain, e.g. example.com", text: $domain)
                        .keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled().accessibilityIdentifier("domain")
                    TextField("Name (optional)", text: $name).accessibilityIdentifier("siteName")
                } footer: { Text("Visits count from this domain and its subdomains.") }
                Section {
                    Picker("Currency", selection: $currency) {
                        ForEach(Locale.commonISOCurrencyCodes, id: \.self) { c in
                            Text("\(c)  \(Locale.current.localizedString(forCurrencyCode: c) ?? "")").tag(c)
                        }
                    }
                    .pickerStyle(.navigationLink)
                }
            }
            .navigationTitle(editing == nil ? "Add website" : "Edit website").navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) { Button("Save") { save() }.disabled(busy || host == nil) }
            }
            .onAppear {
                if let editing, domain.isEmpty { (domain, name, currency) = (editing.domain ?? "", editing.name, editing.currency) }
            }
            .errorAlert($error)
            .interactiveDismissDisabled(busy)
        }
    }

    private func save() {
        guard let host else { return }
        let title = String(name.trimmingCharacters(in: .whitespacesAndNewlines).prefix(80))
        busy = true
        Task {
            defer { busy = false }
            do {
                if let editing {
                    try await model.updateSite(editing.id, name: title.isEmpty ? host : title, host: host, currency: currency)
                } else {
                    _ = try await model.addSite(name: title.isEmpty ? host : title, host: host, currency: currency)
                    tab = AppTab.sites.rawValue // where the snippet is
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

    private var target: String {
        let v = value.trimmingCharacters(in: .whitespacesAndNewlines)
        return type == "path" && op != "contains" && !v.isEmpty && !v.hasPrefix("/") ? "/" + v : v
    }

    var body: some View {
        NavigationStack {
            Form {
                TextField("Goal name, e.g. Signed up", text: $name)
                Section {
                    Picker("Count", selection: $type) { Text("Page visits").tag("path"); Text("Custom events").tag("event") }
                    Picker("When it", selection: $op) { Text("Equals").tag("equals"); Text("Starts with").tag("starts_with"); Text("Contains").tag("contains") }
                    TextField(type == "path" ? "/thank-you" : "signup", text: $value).textInputAutocapitalization(.never).autocorrectionDisabled()
                }
            }
            .navigationTitle("Add goal").navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Save") {
                        busy = true
                        Task {
                            defer { busy = false }
                            do {
                                try await Backend.shared.addGoal(site: siteID, name: name.trimmingCharacters(in: .whitespaces), matchType: type, op: op, value: target)
                                await done()
                                dismiss()
                            } catch { self.error = AppModel.text(error) }
                        }
                    }
                    .disabled(busy || target.isEmpty || name.trimmingCharacters(in: .whitespaces).isEmpty)
                }
            }
            .errorAlert($error)
        }
    }
}
