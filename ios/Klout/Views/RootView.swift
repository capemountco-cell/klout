import SwiftUI

struct RootView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.scenePhase) private var scenePhase
    @AppStorage("tab") private var tab = AppTab.sites.rawValue
    @State private var adding = false
    @State private var tracking = false

    var body: some View {
        @Bindable var model = model
        Group {
            switch model.phase {
            case .loading:
                VStack(spacing: 28) {
                    Image("Logo").resizable().scaledToFit().frame(width: 140).accessibilityLabel("Klout")
                    ProgressView().controlSize(.large).tint(.white)
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity).background(Theme.background.ignoresSafeArea())
            case .failed(let message):
                FailedView(message: message)
            case .ready where model.sites.isEmpty && model.keywords.isEmpty:
                WelcomeView(add: { adding = true }, track: { tracking = true })
            case .ready:
                TabView(selection: Binding { AppTab(saved: tab) } set: { tab = $0.rawValue }) {
                    SitesView().tag(AppTab.sites)
                    RankingsView().tag(AppTab.rankings)
                    ActivityView().tag(AppTab.activity)
                }
            }
        }
        .tint(.white)
        .sheet(isPresented: $adding) { AddSiteSheet() }
        .sheet(isPresented: $tracking, onDismiss: { if !model.keywords.isEmpty { tab = AppTab.rankings.rawValue } }) { AddKeywordSheet() }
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
    let track: () -> Void

    var body: some View {
        VStack(spacing: 0) {
            Spacer()
            Image("Logo").resizable().scaledToFit().frame(height: 40).accessibilityLabel("Klout").padding(.bottom, 20)
            Headline("See who visits and who buys")
            Text("Paste one line of code into your site.\nNo account needed.")
                .font(.subheadline).foregroundStyle(Theme.secondary).multilineTextAlignment(.center).padding(.top, 8)
            Spacer()
            VStack(spacing: 6) {
                Button("Add your website", action: add).buttonStyle(BoxButton(wide: true))
                Button("Only track Google rankings", action: track).buttonStyle(BoxButton(kind: .secondary, wide: true))
            }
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
            Text(message).font(.subheadline).foregroundStyle(Theme.secondary).padding(.bottom, 18)
            Button(busy ? "Trying…" : "Try again") {
                busy = true
                Task { await model.loadSites(); busy = false }
            }
            .buttonStyle(BoxButton(wide: true)).disabled(busy)
        }
        .padding(24)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
        .background(Theme.background.ignoresSafeArea())
    }
}
