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
                .frame(maxWidth: .infinity, maxHeight: .infinity).background(Backdrop(hero: true))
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
        VStack(alignment: .leading, spacing: 0) {
            Image("Logo").resizable().scaledToFit().frame(height: 36).accessibilityLabel("Klout")
            Spacer(minLength: 40)
            Eyebrow("No account needed")
            (Text("See who visits.\nSee where you rank.\n").foregroundStyle(Theme.ink)
                + Text("Know what sells.").foregroundStyle(Color.white.opacity(0.55)))
                .font(.system(size: 38, weight: .semibold)).tracking(-0.8)
                .minimumScaleFactor(0.7)
                .padding(.top, 14)
                .accessibilityAddTraits(.isHeader)
            Text("Add your website and paste in one line of code. Your numbers show up here.")
                .font(.body).foregroundStyle(Color.white.opacity(0.75))
                .padding(.top, 16).padding(.bottom, 32)
            Button("Add your website", action: add).buttonStyle(PillButton())
        }
        .padding(.horizontal, 24).padding(.top, 16).padding(.bottom, 16)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
        .background(Backdrop(hero: true))
    }
}

private struct FailedView: View {
    let message: String
    @Environment(AppModel.self) private var model
    @State private var busy = false

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Spacer()
            Eyebrow("Couldn't open")
            Headline(first: "Klout can't load\nyour data. ", second: "Yet.")
            Text(message).font(.body).foregroundStyle(Theme.secondary).padding(.bottom, 18)
            Button(busy ? "Trying…" : "Try again") {
                busy = true
                Task { await model.loadSites(); busy = false }
            }
            .buttonStyle(PillButton()).disabled(busy)
        }
        .padding(24)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
        .background(Backdrop(hero: true))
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
