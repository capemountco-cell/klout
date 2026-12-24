import SwiftUI
import WebKit

/// A page of your site inside the app. Klout's own tracker is blocked here, so
/// looking at your pages doesn't count as a visit.
struct WebPage: View {
    let url: URL
    @State private var web = WebController()
    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL

    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: 12) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(web.title.isEmpty ? url.host ?? "" : web.title).font(.headline).foregroundStyle(Theme.ink)
                    Text((web.current ?? url).host.map { $0 + ((web.current ?? url).path) } ?? "").font(.subheadline).foregroundStyle(Theme.secondary)
                }
                .lineLimit(1)
                .frame(maxWidth: .infinity, alignment: .leading)
                .accessibilityElement(children: .combine)
                .accessibilityIdentifier("webTitle")
                CircleButton(icon: "xmark", label: "Close page") { dismiss() }
            }
            .padding(.horizontal, Theme.gutter).padding(.vertical, 8)

            ZStack {
                WebContent(web: web).ignoresSafeArea(edges: .horizontal)
                if let problem = web.problem {
                    VStack(spacing: 20) {
                        Text("This page didn't open").font(.title3.weight(.semibold)).foregroundStyle(Theme.ink)
                        Text(problem).font(.callout).foregroundStyle(Theme.secondary).multilineTextAlignment(.center)
                        Button("Try again") { web.load(url) }.buttonStyle(PillButton())
                    }
                    .padding(32).frame(maxWidth: .infinity, maxHeight: .infinity).background(Color.black)
                } else if web.loading {
                    ProgressView().controlSize(.large).tint(.white).padding(20).background(.black.opacity(0.6), in: Circle())
                }
            }

            // In thumb reach.
            HStack {
                CircleButton(icon: "chevron.left", label: "Back") { web.view.goBack() }.disabled(!web.canGoBack)
                Spacer()
                CircleButton(icon: "arrow.clockwise", label: "Reload") { web.load(web.current ?? url) }
                Spacer()
                ShareLink(item: web.current ?? url) {
                    Image(systemName: "square.and.arrow.up").font(.body.weight(.semibold)).foregroundStyle(Theme.ink)
                        .frame(width: Theme.tap, height: Theme.tap).background(Theme.raised, in: Circle()).contentShape(Circle())
                }
                Spacer()
                CircleButton(icon: "safari", label: "Open in Safari") { openURL(web.current ?? url) }
            }
            .padding(.horizontal, 28).padding(.vertical, 10)
        }
        .background(Color.black)
        .task { await web.start(url) }
    }
}

@MainActor
@Observable
final class WebController: NSObject, WKNavigationDelegate, WKUIDelegate {
    private(set) var title = ""
    private(set) var current: URL?
    private(set) var canGoBack = false
    private(set) var loading = true
    private(set) var problem: String?
    @ObservationIgnored let view = WKWebView()
    @ObservationIgnored private var watching: [NSKeyValueObservation] = []

    func start(_ url: URL) async {
        view.navigationDelegate = self
        view.uiDelegate = self
        view.allowsBackForwardNavigationGestures = true
        watching = [
            view.observe(\.title) { [weak self] v, _ in MainActor.assumeIsolated { self?.title = v.title ?? "" } },
            view.observe(\.url) { [weak self] v, _ in MainActor.assumeIsolated { self?.current = v.url } },
            view.observe(\.canGoBack) { [weak self] v, _ in MainActor.assumeIsolated { self?.canGoBack = v.canGoBack } },
        ]
        let rules = #"[{"trigger":{"url-filter":"/klout-collect"},"action":{"type":"block"}}]"#
        if let list = try? await WKContentRuleListStore.default().compileContentRuleList(forIdentifier: "no-tracker", encodedContentRuleList: rules) {
            view.configuration.userContentController.add(list)
        }
        load(url)
    }

    func load(_ url: URL) {
        problem = nil
        view.load(URLRequest(url: url))
    }

    func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) { loading = true; problem = nil }
    func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) { loading = false }
    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { failed(error) }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) { failed(error) }

    private func failed(_ error: Error) {
        loading = false
        // Going somewhere else before a page finished isn't a failure.
        let e = error as NSError
        if e.code != NSURLErrorCancelled, e.domain != "WebKitErrorDomain" { problem = error.localizedDescription }
    }

    /// Links that ask for a new tab open right here.
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction,
                 windowFeatures: WKWindowFeatures) -> WKWebView? {
        if action.targetFrame == nil { webView.load(action.request) }
        return nil
    }
}

private struct WebContent: UIViewRepresentable {
    let web: WebController
    func makeUIView(context: Context) -> WKWebView { web.view }
    func updateUIView(_ view: WKWebView, context: Context) {}
}
