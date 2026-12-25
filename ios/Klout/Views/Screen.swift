import SwiftUI

/// One of the three main screens: title and actions on top, the floating bar below.
struct Screen<Title: View, Actions: View, Content: View>: View {
    let refresh: () async -> Void
    @ViewBuilder let title: Title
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
                title
                Spacer(minLength: 8)
                actions
            }
            .frame(minHeight: Theme.tap)
            .padding(.horizontal, Theme.gutter).padding(.vertical, 8)
            // Solid, with a short fade below, so nothing shows behind the title.
            .background {
                VStack(spacing: 0) {
                    Color.black
                    LinearGradient(colors: [.black, .black.opacity(0)], startPoint: .top, endPoint: .bottom).frame(height: 14)
                }
                .padding(.bottom, -14)
                .ignoresSafeArea()
                .allowsHitTesting(false)
            }
        }
        .safeAreaInset(edge: .bottom, spacing: 0) { FloatingBar() }
        .background(Theme.background.ignoresSafeArea())
        .toolbar(.hidden, for: .navigationBar, .tabBar)
    }
}

enum AppTab: String, CaseIterable {
    case sites, rankings, activity
    var title: String { rawValue.capitalized }
    var icon: String {
        switch self {
        case .sites: "globe"
        case .rankings: "list.number"
        case .activity: "bell.fill"
        }
    }
    /// What was saved, or Sites when it names a tab that no longer exists.
    init(saved: String) { self = AppTab(rawValue: saved) ?? .sites }
}

struct FloatingBar: View {
    @Environment(AppModel.self) private var model
    @AppStorage("tab") private var saved = AppTab.sites.rawValue

    var body: some View {
        let tab = AppTab(saved: saved)
        HStack(spacing: 4) {
            ForEach(AppTab.allCases, id: \.self) { t in
                let on = tab == t
                Button {
                    // Tapping Sites from inside a site goes back to the list.
                    if on, t == .sites { model.homeTaps += 1 }
                    saved = t.rawValue
                } label: {
                    VStack(spacing: 4) {
                        Image(systemName: t.icon).font(.system(size: 20, weight: .semibold)).frame(height: 24)
                        Text(t.title).font(.system(size: 13, weight: .semibold)).lineLimit(1)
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
        .background(Color(rgb: 0x1C1C1E), in: RoundedRectangle(cornerRadius: 28, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 28, style: .continuous).strokeBorder(Theme.hairline, lineWidth: 1))
        .padding(.horizontal, Theme.gutter).padding(.top, 8).padding(.bottom, 6)
        // Hides what scrolls behind and below the bar.
        .background(alignment: .bottom) {
            LinearGradient(stops: [.init(color: .black.opacity(0), location: 0), .init(color: .black, location: 0.35)], startPoint: .top, endPoint: .bottom)
                .ignoresSafeArea().allowsHitTesting(false)
        }
        .sensoryFeedback(.selection, trigger: saved)
    }
}

/// Where a row leads.
enum Route: Hashable { case site(UUID), keyword(UUID) }

extension View {
    /// A page opened from a main screen: native back button, no floating bar.
    func detailPage(_ title: String) -> some View {
        scrollIndicators(.hidden)
            .background(Theme.background.ignoresSafeArea())
            .navigationTitle(title)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar(.visible, for: .navigationBar)
            .toolbar(.hidden, for: .tabBar)
            .toolbarBackground(.black.opacity(0.8), for: .navigationBar)
            .tint(.white)
    }
}

/// A form in a sheet. Close stays at the top and its one action above the keyboard, however long it is.
struct FormSheet<Content: View>: View {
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
                if let detail { Text(detail).font(.callout).foregroundStyle(Theme.secondary) }
                content
            }
            .padding(.horizontal, Theme.gutter).padding(.top, 4).padding(.bottom, Theme.gutter)
        }
        .safeAreaInset(edge: .top, spacing: 0) {
            HStack {
                Headline(title)
                Spacer(minLength: 12)
                CircleButton(icon: "xmark", label: "Close") { dismiss() }.disabled(busy)
            }
            .padding(.horizontal, Theme.gutter).padding(.top, 28).padding(.bottom, 8)
            .background(Theme.sheet)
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
