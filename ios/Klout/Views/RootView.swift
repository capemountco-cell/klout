import SwiftUI

enum AppTab: String { case overview, live, rankings, sites, settings }

struct RootView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.scenePhase) private var scenePhase
    @AppStorage("tab") private var tab = AppTab.overview.rawValue

    var body: some View {
        Group {
            switch model.phase {
            case .loading:
                ProgressView("Setting up your workspace").frame(maxWidth: .infinity, maxHeight: .infinity).background(Theme.background)
            case .failed(let message):
                FailedView(message: message)
            case .ready:
                TabView(selection: $tab) {
                    OverviewView().tabItem { Label("Overview", systemImage: "chart.xyaxis.line") }.tag(AppTab.overview.rawValue)
                    LiveView().tabItem { Label("Live", systemImage: "dot.radiowaves.left.and.right") }.tag(AppTab.live.rawValue)
                    RankingsView().tabItem { Label("Rankings", systemImage: "list.number") }.tag(AppTab.rankings.rawValue)
                    SitesView().tabItem { Label("Sites", systemImage: "globe") }.tag(AppTab.sites.rawValue)
                    SettingsView().tabItem { Label("Settings", systemImage: "gearshape") }.tag(AppTab.settings.rawValue)
                }
            }
        }
        .task { await model.loadSites() }
        .onChange(of: scenePhase) { old, new in
            if new == .active, old == .background || old == .inactive, model.phase == .ready {
                Task { await model.loadSites() }
            }
        }
    }
}

private struct FailedView: View {
    let message: String
    @Environment(AppModel.self) private var model
    @State private var opening = false
    @State private var busy = false

    var body: some View {
        ContentUnavailableView {
            Label("Klout couldn't open", systemImage: "exclamationmark.triangle")
        } description: {
            Text(message)
        } actions: {
            Button(busy ? "Trying…" : "Try again") {
                busy = true
                Task { await model.loadSites(); busy = false }
            }
            .buttonStyle(.borderedProminent).controlSize(.large).disabled(busy)
            Button("Open with handle and PIN") { opening = true }.controlSize(.large)
        }
        .background(Theme.background)
        .sheet(isPresented: $opening) { AccessSheet(mode: .open) }
    }
}

/// Chooses which site the figures cover.
struct ScopeMenu: View {
    @Environment(AppModel.self) private var model
    var body: some View {
        @Bindable var model = model
        if model.sites.count > 1 {
            Menu {
                Picker("Website", selection: $model.siteID) {
                    Text("All sites").tag(UUID?.none)
                    ForEach(model.sites) { Text($0.name).tag(UUID?.some($0.id)) }
                }
            } label: {
                HStack(spacing: 4) {
                    Text(model.scopeTitle).lineLimit(1)
                    Image(systemName: "chevron.up.chevron.down").imageScale(.small)
                }
                .font(.subheadline.weight(.medium))
                .frame(minHeight: 44)
            }
            .accessibilityLabel("Website: \(model.scopeTitle)")
        }
    }
}

struct NoSitesView: View {
    let title: String
    let detail: String
    @State private var adding = false
    var body: some View {
        ContentUnavailableView {
            Label(title, systemImage: "globe")
        } description: {
            Text(detail)
        } actions: {
            Button("Add a website") { adding = true }.buttonStyle(.borderedProminent).controlSize(.large)
        }
        .sheet(isPresented: $adding) { AddSiteSheet() }
    }
}
