import SwiftUI

struct OverviewView: View {
    @Environment(AppModel.self) private var model
    @AppStorage("metric") private var metricID = Metric.revenue.rawValue
    @AppStorage("tab") private var tab = AppTab.overview.rawValue
    @State private var following = false
    @State private var adding = false
    @Environment(\.dynamicTypeSize) private var typeSize
    @AppStorage("dimension") private var dimensionID = Dimension.source.rawValue

    private var metric: Metric { Metric(rawValue: metricID) ?? .revenue }
    private var dimension: Dimension { Dimension(rawValue: dimensionID) ?? .source }
    private struct Scope: Equatable { let site: UUID?; let period: Period; let count: Int }

    var body: some View {
        @Bindable var model = model
        NavigationStack {
            Screen(refresh: { await model.loadSites(); await model.loadOverview() }) {
                if model.siteID == nil || model.sites.count == 1 {
                    Button { adding = true } label: {
                        Label("Website", systemImage: "plus").font(.callout.weight(.semibold)).foregroundStyle(Theme.ink)
                            .lineLimit(1).dynamicTypeSize(...DynamicTypeSize.xxxLarge)
                            .padding(.horizontal, 18).frame(minHeight: Theme.tap)
                            .background(Theme.raised, in: Capsule())
                            .overlay(Capsule().strokeBorder(Theme.hairline, lineWidth: 1))
                            .contentShape(Capsule())
                    }
                    .buttonStyle(PressableCard()).accessibilityLabel("Add website")
                } else { ScopeMenu() }
            } content: {
                if model.siteID != nil, model.sites.count > 1 {
                    Button { withAnimation(.snappy) { model.siteID = nil } } label: {
                        Label("All sites", systemImage: "chevron.left").font(.body.weight(.semibold)).foregroundStyle(Theme.ink)
                            .frame(maxWidth: .infinity, minHeight: Theme.tap, alignment: .leading).contentShape(Rectangle())
                    }
                    .buttonStyle(PressableCard()).accessibilityIdentifier("allSites")
                }
                if let o = model.overview { greeting(o) }
                Chips(options: Period.allCases.map { ($0, $0.label) }, selection: $model.period)
                if let error = model.overviewError { Notice(icon: "wifi.exclamationmark", text: error) }
                if let o = model.overview {
                    content(o)
                } else if model.overviewError == nil {
                    ProgressView().controlSize(.large).tint(.white).frame(maxWidth: .infinity, minHeight: 320)
                }
            }
            .task(id: Scope(site: model.siteID, period: model.period, count: model.sites.count)) { await model.loadOverview() }
            .sheet(isPresented: $adding) { AddSiteSheet() }
            .sheet(isPresented: $following) { FollowSheet(siteID: model.siteID) }
        }
    }

    /// The two numbers that matter most, as a sentence.
    private func greeting(_ o: Overview) -> some View {
        let quiet = Color.white.opacity(0.55)
        func strong(_ s: String) -> Text { Text(s).foregroundStyle(Theme.ink) }
        let visitors = strong("\(Format.count(o.current.visitors)) \(o.current.visitors == 1 ? "visitor" : "visitors")")
        let money = o.current.revenueMinor > 0
            ? Text(" and made ").foregroundStyle(quiet) + strong(Format.money(minor: Double(o.current.revenueMinor), currency: o.currency, compact: true)) : Text("")
        return (Text("You got ").foregroundStyle(quiet) + visitors + money + Text(" \(model.period.phrase).").foregroundStyle(quiet))
            .font(.title.weight(.semibold)).tracking(-0.5).monospacedDigit()
            .fixedSize(horizontal: false, vertical: true)
            .accessibilityAddTraits(.isHeader)
            .accessibilityIdentifier("greeting")
    }

    @ViewBuilder private func content(_ o: Overview) -> some View {
        if model.siteID == nil, let each = o.sites, each.count > 1 {
            ForEach(each) { f in
                if let site = model.sites.first(where: { $0.id == f.siteId }) {
                    Button { withAnimation(.snappy) { model.siteID = site.id } } label: { SiteCard(site: site, figures: f) }
                        .buttonStyle(PressableCard())
                        .accessibilityIdentifier("siteCard")
                }
            }
            SectionTitle("All sites together").padding(.top, 16)
        }
        if let online = model.online {
            Button { tab = AppTab.live.rawValue } label: {
                HStack(spacing: 12) {
                    Circle().fill(online > 0 ? Theme.positive : Color.white.opacity(0.35)).frame(width: 10, height: 10)
                    Text("\(Text(Format.count(online)).fontWeight(.semibold)) \(online == 1 ? "visitor" : "visitors") right now")
                    Spacer(minLength: 0)
                    Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(Theme.secondary)
                }
                .font(.body).monospacedDigit().foregroundStyle(Theme.ink)
                .padding(.horizontal, 18).frame(minHeight: 52)
                .background(Theme.panel, in: Capsule())
                .overlay(Capsule().strokeBorder(Theme.hairline, lineWidth: 1))
                .contentShape(Capsule())
            }
            .buttonStyle(PressableCard())
            .accessibilityIdentifier("online")
        }

        // Right above the chart they change.
        LazyVGrid(columns: [GridItem(.adaptive(minimum: typeSize.isAccessibilitySize ? 160 : 102), spacing: 8)], spacing: 8) {
            ForEach(Metric.allCases) { m in tile(m, o) }
        }
        .sensoryFeedback(.selection, trigger: metricID)

        TrendCard(overview: o, metric: metric, mentions: model.mentionDays)
            .id("\(model.siteID?.uuidString ?? "all")-\(o.points.first?.day ?? "")-\(o.points.count)")

        InsightsSection()

        if model.termsLoaded { follow }

        SectionTitle("Where visitors come from and go").padding(.top, 16)
        Chips(options: Dimension.allCases.map { ($0.rawValue, $0.title) }, selection: $dimensionID, scrolls: true)
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                Text(dimension.title)
                Spacer()
                Text("Visitors")
            }
            .font(.subheadline.weight(.medium)).foregroundStyle(Theme.secondary).padding(.horizontal, 14)
            BarList(rows: (o.breakdowns[dimension.rawValue] ?? []).map { .init(id: $0.key, label: dimension.label(for: $0.key), value: $0.visitors) },
                    empty: dimension == .goal ? "No goals reached yet. Add goals from a site's page." : "No visits in this period.",
                    open: dimension == .page ? { row in Task { await model.open(path: row.id) } } : nil)
        }
        .panel(padding: 14)

        SectionTitle("Each visit").padding(.top, 16)
        LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 12), count: 2), spacing: 12) {
            Fact(label: "Bounce rate", value: Format.percent(o.totals.sessions > 0 ? Double(o.totals.bouncedSessions) / Double(o.totals.sessions) : 0))
            Fact(label: "Average visit", value: Format.duration(o.totals.avgDurationSeconds))
            Fact(label: "Orders", value: Format.count(o.current.purchases))
            Fact(label: "Goals reached", value: Format.count(o.totals.goalCompletions))
        }

        if o.mixedCurrency {
            Text("Revenue covers only your \(o.currency) sites. Pick one site to see another currency.")
                .font(.subheadline).foregroundStyle(Theme.secondary)
        }
    }

    /// Offers X tracking until there is a phrase, then says if it isn't working.
    @ViewBuilder private var follow: some View {
        let terms = model.visibleTerms
        if terms.isEmpty {
            VStack(alignment: .leading, spacing: 12) {
                SectionTitle("See who's posting about you")
                Text("Follow your brand on X. Each post shows up on your chart, on the day it was posted.")
                    .font(.callout).foregroundStyle(Theme.secondary)
                Button("Follow a phrase on X") { following = true }.buttonStyle(PillButton(kind: .secondary))
            }
            .panel()
        } else if terms.contains(where: { model.searching.contains($0.id) }) {
            HStack(spacing: 12) {
                ProgressView().tint(.white)
                Text("Looking for posts on X…").font(.callout).foregroundStyle(Theme.ink)
            }
            .panel(padding: 16)
        } else if let e = terms.compactMap(\.lastError).first {
            Notice(icon: "exclamationmark.triangle", text: "Couldn't search X: \(e). Klout keeps trying every hour.")
        }
    }

    /// Tapping a tile puts that number in the chart.
    private func tile(_ m: Metric, _ o: Overview) -> some View {
        let on = m == metric
        let change = o.current.change(m, from: o.previous)
        return Button { withAnimation(.snappy) { metricID = m.rawValue } } label: {
            VStack(alignment: .leading, spacing: 5) {
                Text(m.label).font(.footnote.weight(.medium)).foregroundStyle(on ? Color.black.opacity(0.65) : Theme.secondary).lineLimit(1).minimumScaleFactor(0.65)
                Text(m.format(o.current.value(m), currency: o.currency, compact: true))
                    .font(.title2.weight(.semibold)).monospacedDigit().lineLimit(1).minimumScaleFactor(0.55)
                    .foregroundStyle(on ? Color.black : Theme.ink)
                Text(change.map(Format.change) ?? "–").font(.footnote.weight(.semibold)).monospacedDigit()
                    .foregroundStyle(on ? Color.black.opacity(0.65) : change.map { $0 > 0 ? Theme.positive : $0 < 0 ? Theme.negative : Theme.secondary } ?? Theme.secondary)
                    .accessibilityLabel(change.map { "\(Format.change($0)) vs. the period before" } ?? "")
            }
            .frame(maxWidth: .infinity, minHeight: 92, alignment: .leading)
            .padding(.horizontal, 12)
            .background(on ? Color.white : Theme.panel, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
            .overlay { if !on { RoundedRectangle(cornerRadius: 18, style: .continuous).strokeBorder(Theme.hairline, lineWidth: 1) } }
            .contentShape(Rectangle())
        }
        .buttonStyle(PressableCard())
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(on ? [.isButton, .isSelected] : .isButton)
        .accessibilityIdentifier("metric-\(m.rawValue)")
    }
}
