import SwiftUI

/// One of the five main screens: logo and actions on top, the floating bar below.
struct Screen<Actions: View, Content: View>: View {
    let refresh: () async -> Void
    @ViewBuilder let actions: Actions
    @ViewBuilder let content: Content

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) { content }
                .padding(.horizontal, Theme.gutter).padding(.top, 12).padding(.bottom, 24)
        }
        .scrollIndicators(.hidden)
        .refreshable { await refresh() }
        .safeAreaInset(edge: .top, spacing: 0) {
            HStack(spacing: 10) {
                Image("Logo").resizable().scaledToFit().frame(height: 30).accessibilityLabel("Klout")
                Spacer(minLength: 12)
                actions
            }
            .frame(minHeight: Theme.tap)
            .padding(.horizontal, Theme.gutter).padding(.vertical, 8)
            // Blurs what scrolls under it, and fades out below.
            .background {
                Rectangle().fill(.ultraThinMaterial).overlay(Color.black.opacity(0.6))
                    .mask(LinearGradient(stops: [.init(color: .black, location: 0.72), .init(color: .clear, location: 1)], startPoint: .top, endPoint: .bottom))
                    .padding(.bottom, -14)
                    .ignoresSafeArea()
                    .allowsHitTesting(false)
            }
        }
        .safeAreaInset(edge: .bottom, spacing: 0) { FloatingBar() }
        .background(Backdrop())
        .toolbar(.hidden, for: .navigationBar, .tabBar)
    }
}

/// Eyebrow and headline at the top of a screen.
struct ScreenTitle: View {
    let eyebrow: String
    let first: String
    var second = ""
    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Eyebrow(eyebrow)
            Headline(first: first, second: second)
        }
        .padding(.vertical, 8)
    }
}

enum AppTab: String, CaseIterable {
    case overview, live, rankings, sites, settings
    var title: String { rawValue.capitalized }
    var icon: String {
        switch self {
        case .overview: "chart.xyaxis.line"
        case .live: "dot.radiowaves.left.and.right"
        case .rankings: "list.number"
        case .sites: "globe"
        case .settings: "gearshape.fill"
        }
    }
}

private struct FloatingBar: View {
    @AppStorage("tab") private var tab = AppTab.overview.rawValue

    var body: some View {
        HStack(spacing: 2) {
            ForEach(AppTab.allCases, id: \.self) { t in
                let on = tab == t.rawValue
                Button { tab = t.rawValue } label: {
                    VStack(spacing: 4) {
                        Image(systemName: t.icon).font(.system(size: 20, weight: .semibold)).frame(height: 24)
                        Text(t.title).font(.system(size: 12, weight: .semibold)).lineLimit(1).minimumScaleFactor(0.85)
                    }
                    .foregroundStyle(on ? Color.black : Color.white.opacity(0.8))
                    .frame(maxWidth: .infinity, minHeight: 58)
                    .background(on ? Color.white : .clear, in: RoundedRectangle(cornerRadius: 22, style: .continuous))
                    .contentShape(Rectangle())
                }
                .buttonStyle(PressableCard())
                .accessibilityLabel(t.title)
                .accessibilityAddTraits(on ? .isSelected : [])
                .accessibilityIdentifier("tab-\(t.rawValue)")
            }
        }
        .padding(6)
        .background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: 28, style: .continuous))
        .background(Color.black.opacity(0.55), in: RoundedRectangle(cornerRadius: 28, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 28, style: .continuous).strokeBorder(Theme.hairline, lineWidth: 1))
        .shadow(color: .black.opacity(0.6), radius: 24, y: 12)
        .padding(.horizontal, 12).padding(.top, 8).padding(.bottom, 6)
        .sensoryFeedback(.selection, trigger: tab)
    }
}

extension View {
    /// A page opened from a main screen: native back button, no floating bar.
    func detailPage(_ title: String) -> some View {
        scrollIndicators(.hidden)
            .background(Backdrop())
            .navigationTitle(title)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar(.visible, for: .navigationBar)
            .toolbar(.hidden, for: .tabBar)
            .toolbarBackground(.black.opacity(0.8), for: .navigationBar)
            .tint(.white)
    }
}

/// A form in a sheet, with its one action always in reach above the keyboard.
struct FormSheet<Content: View>: View {
    let eyebrow: String
    let title: String
    var detail: String?
    let action: String
    let enabled: Bool
    let busy: Bool
    let submit: () -> Void
    @ViewBuilder let content: Content
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 24) {
                HStack(alignment: .top) {
                    VStack(alignment: .leading, spacing: 8) {
                        Eyebrow(eyebrow)
                        Headline(first: title)
                        if let detail { Text(detail).font(.callout).foregroundStyle(Theme.secondary) }
                    }
                    Spacer(minLength: 12)
                    CircleButton(icon: "xmark", label: "Close") { dismiss() }.disabled(busy)
                }
                content
            }
            .padding(Theme.gutter).padding(.top, 12)
        }
        .scrollDismissesKeyboard(.interactively)
        .bottomAction {
            Button(action: submit) {
                if busy { ProgressView().tint(.black) } else { Text(action) }
            }
            .buttonStyle(PillButton())
            .disabled(busy || !enabled)
            .accessibilityIdentifier("submit")
        }
        .background(Theme.sheet)
        .interactiveDismissDisabled(busy)
        .presentationDragIndicator(.visible)
        .presentationCornerRadius(28)
    }
}
