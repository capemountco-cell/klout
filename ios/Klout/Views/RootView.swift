import SwiftUI

struct RootView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.scenePhase) private var scenePhase
    @AppStorage("tab") private var tab = AppTab.overview.rawValue
    @State private var adding = false

    var body: some View {
        @Bindable var model = model
        Group {
            switch model.phase {
            case .loading:
                VStack(spacing: 28) {
                    Image("Logo").resizable().scaledToFit().frame(width: 190).accessibilityLabel("Klout")
                    ProgressView().controlSize(.large).tint(.white)
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity).background(Theme.background.ignoresSafeArea())
            case .failed(let message):
                FailedView(message: message)
            case .ready where model.sites.isEmpty:
                WelcomeView { adding = true }
            case .ready:
                TabView(selection: $tab) {
                    OverviewView().tag(AppTab.overview.rawValue)
                    LiveView().tag(AppTab.live.rawValue)
                    RankingsView().tag(AppTab.rankings.rawValue)
                    SitesView().tag(AppTab.sites.rawValue)
                    SettingsView().tag(AppTab.settings.rawValue)
                }
            }
        }
        .tint(.white)
        .sheet(isPresented: $adding) { AddSiteSheet() }
        .fullScreenCover(item: $model.page) { WebPage(url: $0.url) }
        .errorAlert($model.pageError)
        .task { await model.loadSites() }
        .onChange(of: scenePhase) { old, new in
            if new == .active, old == .background || old == .inactive, model.phase == .ready {
                Task { await model.loadSites() }
            }
        }
    }
}

/// What a new install opens to: one message, one button.
private struct WelcomeView: View {
    let add: () -> Void

    var body: some View {
        VStack(spacing: 0) {
            Spacer()
            Image("Logo").resizable().scaledToFit().frame(height: 52).accessibilityLabel("Klout").padding(.bottom, 28)
            Headline("See who visits and who buys")
            Text("Paste one line of code into your site.\nNo account needed.")
                .font(.body).foregroundStyle(Theme.secondary).multilineTextAlignment(.center).padding(.top, 8)
            Spacer()
            Button("Add your website", action: add).buttonStyle(PillButton())
        }
        .padding(.horizontal, 24).padding(.vertical, 16)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(Theme.background.ignoresSafeArea())
    }
}

private struct FailedView: View {
    let message: String
    @Environment(AppModel.self) private var model
    @State private var busy = false

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Spacer()
            Headline("Klout can't load your data")
            Text(message).font(.body).foregroundStyle(Theme.secondary).padding(.bottom, 18)
            Button(busy ? "Trying…" : "Try again") {
                busy = true
                Task { await model.loadSites(); busy = false }
            }
            .buttonStyle(PillButton()).disabled(busy)
        }
        .padding(24)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
        .background(Theme.background.ignoresSafeArea())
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
                HStack(spacing: 8) {
                    Text(model.scopeTitle).lineLimit(1)
                    Image(systemName: "chevron.up.chevron.down").font(.footnote.weight(.semibold))
                }
                .font(.callout.weight(.semibold)).foregroundStyle(Theme.ink)
                .padding(.horizontal, 18).frame(minHeight: Theme.tap)
                .background(Theme.raised, in: Capsule())
                .overlay(Capsule().strokeBorder(Theme.hairline, lineWidth: 1))
            }
            .accessibilityLabel("Website: \(model.scopeTitle)")
        }
    }
}
