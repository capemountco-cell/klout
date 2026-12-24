import SwiftUI

/// One site at a glance: who's there, its visitors, and its revenue below them.
struct SiteCard: View {
    let site: Site
    /// nil while the numbers load.
    let figures: SiteFigures?

    var body: some View {
        let change = figures.flatMap { $0.current.change(.visitors, from: $0.previous) }
        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 12) {
                SiteIcon(domain: site.domain, name: site.name)
                VStack(alignment: .leading, spacing: 4) {
                    Text(site.name).font(.body.weight(.semibold)).foregroundStyle(Theme.ink).lineLimit(1).truncationMode(.middle)
                    SiteStatus(site: site)
                }
                Spacer(minLength: 4)
                if let f = figures?.current {
                    VStack(alignment: .trailing, spacing: 4) {
                        Text(Format.count(f.visitors)).font(.title3.weight(.semibold)).foregroundStyle(Theme.ink)
                            .accessibilityLabel("\(Format.count(f.visitors)) visitors")
                        if let change {
                            Text(Format.change(change)).font(.subheadline.weight(.semibold))
                                .foregroundStyle(change > 0 ? Theme.positive : change < 0 ? Theme.negative : Theme.secondary)
                                .accessibilityLabel("\(Format.change(change)) vs. the period before")
                        }
                    }
                    .monospacedDigit().fixedSize()
                }
                Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(Theme.secondary)
            }
            if let figures, figures.current.visitors > 0 {
                MiniColumns(visitors: figures.points.map { Double($0.visitors) }, revenue: figures.points.map { Double($0.revenueMinor) })
                    .accessibilityHidden(true)
                if figures.current.revenueMinor > 0 {
                    Text("\(Text(Format.money(minor: Double(figures.current.revenueMinor), currency: site.currency, compact: true)).fontWeight(.semibold).foregroundStyle(Theme.ink)) revenue")
                        .font(.subheadline).monospacedDigit().foregroundStyle(Theme.secondary)
                }
            }
        }
        .panel(padding: 16)
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
    }
}

/// The site's own favicon, or its first letter.
struct SiteIcon: View {
    let domain: String?
    let name: String
    var body: some View {
        AsyncImage(url: domain.flatMap { URL(string: "https://\($0)/favicon.ico") }) { $0.resizable().scaledToFit() } placeholder: {
            Text(name.prefix(1).uppercased()).font(.system(size: 16, weight: .bold)).foregroundStyle(.black)
                .frame(width: 32, height: 32).background(.white)
        }
        .frame(width: 32, height: 32)
        .clipShape(RoundedRectangle(cornerRadius: 9, style: .continuous))
        .accessibilityHidden(true)
    }
}

/// The site's graph in miniature: visitors above the line, revenue below it.
private struct MiniColumns: View {
    let visitors: [Double]
    let revenue: [Double]

    var body: some View {
        let sold = revenue.contains { $0 > 0 }
        Canvas { context, size in
            ColumnDrawing.mirrored(up: visitors, down: sold ? revenue : nil, line: 42, upRoom: 42, downRoom: 18, openLast: false, in: context, width: size.width)
        }
        .frame(height: sold ? 64 : 42)
    }
}
