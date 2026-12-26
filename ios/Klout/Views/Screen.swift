import SwiftUI

/// One of the three main screens: title and actions on top, the tabs below.
struct Screen<Title: View, Actions: View, Content: View>: View {
    let name: String
    let refresh: () async -> Void
    @ViewBuilder let title: Title
    @ViewBuilder let actions: Actions
    @ViewBuilder let content: Content

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 10) { content }
                .padding(.horizontal, Theme.gutter).padding(.top, 6).padding(.bottom, 16)
        }
        .scrollIndicators(.hidden)
        .refreshable { await refresh() }
        .safeAreaInset(edge: .top, spacing: 0) {
            HStack(spacing: 10) {
                title
                Spacer(minLength: 8)
                HStack(spacing: 2) { actions }
            }
            .frame(minHeight: Theme.tap)
            .padding(.leading, 16).padding(.trailing, 7).padding(.vertical, 4)
            .background(Theme.background)
        }
        .safeAreaInset(edge: .bottom, spacing: 0) { TabBar() }
        .background(Theme.background.ignoresSafeArea())
        // The name the back button shows on the next page.
        .navigationTitle(name)
        .toolbar(.hidden, for: .navigationBar, .tabBar)
    }
}

enum AppTab: String, CaseIterable {
    case sites, rankings, activity
    var title: String { rawValue.capitalized }
    var icon: String {
        switch self {
        case .sites: "globe"
        case .rankings: "chart.bar.fill"
        case .activity: "bell.fill"
        }
    }
    /// What was saved, or Sites when it names a tab that no longer exists.
    init(saved: String) { self = AppTab(rawValue: saved) ?? .sites }
}

struct TabBar: View {
    @Environment(AppModel.self) private var model
    @AppStorage("tab") private var saved = AppTab.sites.rawValue

    var body: some View {
        let tab = AppTab(saved: saved)
        VStack(spacing: 0) {
            Hairline()
            HStack(spacing: 0) {
                ForEach(AppTab.allCases, id: \.self) { t in
                    let on = tab == t
                    Button {
                        // Tapping the tab you're on goes back to its first page.
                        if on { model.homeTaps[t.rawValue, default: 0] += 1 }
                        saved = t.rawValue
                    } label: {
                        VStack(spacing: 2) {
                            Image(systemName: t.icon).font(.system(size: 16, weight: .medium)).frame(width: 46, height: 27)
                                .background(on ? Theme.picked : .clear, in: RoundedRectangle(cornerRadius: 8, style: .continuous))
                            Text(t.title).font(.system(size: 11, weight: .medium)).lineLimit(1)
                        }
                        .foregroundStyle(on ? Theme.ink : Theme.secondary)
                        .frame(maxWidth: .infinity, minHeight: 52)
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(PressableCard())
                    .accessibilityLabel(t.title)
                    .accessibilityAddTraits(on ? .isSelected : [])
                    .accessibilityIdentifier("tab-\(t.rawValue)")
                }
            }
            .padding(.horizontal, 12)
        }
        .background(Color(rgb: 0x0E0F11).ignoresSafeArea())
        .sensoryFeedback(.selection, trigger: saved)
    }
}

/// Where a row leads.
enum Route: Hashable { case site(UUID), keyword(UUID) }

extension View {
    /// A page opened from a main screen: native back button, tabs still there.
    func detailPage(_ title: String) -> some View {
        scrollIndicators(.hidden)
            .safeAreaInset(edge: .bottom, spacing: 0) { TabBar() }
            .background(Theme.background.ignoresSafeArea())
            .navigationTitle(title)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar(.visible, for: .navigationBar)
            .toolbar(.hidden, for: .tabBar)
            .toolbarBackground(Theme.background, for: .navigationBar)
            .toolbarBackground(.visible, for: .navigationBar)
            .tint(.white)
    }
}

/// The top line of a sheet: leave on the left, its one action on the right.
struct SheetBar<Action: View>: View {
    let title: String
    var leave = "Cancel"
    var busy = false
    @ViewBuilder let action: Action
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        ZStack {
            Text(title).font(.callout.weight(.semibold)).foregroundStyle(Theme.ink).oneLine().padding(.horizontal, 96).accessibilityAddTraits(.isHeader)
            HStack {
                Button(leave) { dismiss() }.buttonStyle(BoxButton(kind: .secondary)).disabled(busy)
                Spacer(minLength: 0)
                action
            }
        }
        .padding(.horizontal, Theme.gutter).padding(.top, 12).padding(.bottom, 6)
        .background(Theme.sheet)
    }
}

/// A form in a sheet. Its action stays in sight at the top, however long it is.
struct FormSheet<Content: View>: View {
    let title: String
    var leave = "Cancel"
    let action: String
    let enabled: Bool
    let busy: Bool
    let submit: () -> Void
    @ViewBuilder let content: Content

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 10) { content }
                .padding(.horizontal, Theme.gutter).padding(.top, 6).padding(.bottom, 24)
        }
        .safeAreaInset(edge: .top, spacing: 0) {
            SheetBar(title: title, leave: leave, busy: busy) {
                Button(action: submit) {
                    ZStack {
                        Text(action).opacity(busy ? 0 : 1)
                        if busy { ProgressView().tint(.black) }
                    }
                }
                .buttonStyle(BoxButton())
                .disabled(busy || !enabled)
                .accessibilityIdentifier("submit")
            }
        }
        .scrollDismissesKeyboard(.interactively)
        .background(Theme.sheet)
        .interactiveDismissDisabled(busy)
        .presentationCornerRadius(18)
    }
}
