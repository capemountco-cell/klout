import SwiftUI

/// One site at a glance: its visitors as a line, its revenue as bars.
struct SiteCard: View {
    let site: Site
    let figures: SiteFigures

    var body: some View {
        let f = figures.current, change = f.change(.visitors, from: figures.previous)
        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 12) {
                SiteIcon(domain: site.domain, name: site.name)
                Text(site.name).font(.title3.weight(.semibold)).foregroundStyle(Theme.ink).lineLimit(1).truncationMode(.middle)
                Spacer(minLength: 4)
                if let change {
                    Text(Format.change(change)).font(.subheadline.weight(.semibold)).monospacedDigit()
                        .foregroundStyle(change > 0 ? Theme.positive : change < 0 ? Theme.negative : Theme.secondary)
                        .accessibilityLabel("\(Format.change(change)) vs. the period before")
                }
                Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(Theme.secondary)
            }
            Sparkline(visitors: figures.points.map { Double($0.visitors) }, revenue: figures.points.map { Double($0.revenueMinor) })
                .accessibilityHidden(true)
            (Text(Format.count(f.visitors)).fontWeight(.semibold).foregroundStyle(Theme.ink) + Text(f.visitors == 1 ? " visitor" : " visitors")
                + (f.revenueMinor > 0
                    ? Text("  ·  ") + Text(Format.money(minor: Double(f.revenueMinor), currency: site.currency, compact: true)).fontWeight(.semibold).foregroundStyle(Theme.ink) + Text(" revenue")
                    : Text("")))
                .font(.callout).monospacedDigit().foregroundStyle(Theme.secondary)
        }
        .panel(padding: 18)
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

/// Shape only, with no axis. Revenue has its own strip underneath, so the bars
/// never run into the line.
private struct Sparkline: View {
    let visitors: [Double]
    let revenue: [Double]

    static func height(_ sold: Bool) -> CGFloat { sold ? 100 : 72 }

    var body: some View {
        let sold = revenue.contains { $0 > 0 }
        Canvas { context, size in
            guard visitors.count > 1 else { return }
            let floor: CGFloat = 72
            let spacing = size.width / CGFloat(visitors.count - 1)
            let bar = min(max(spacing * 0.62, 2), 10)
            let inset = sold ? max(bar / 2, 4) : 4
            let step = (size.width - inset * 2) / CGFloat(visitors.count - 1)
            let peak = max(visitors.max() ?? 0, 1), most = max(revenue.max() ?? 0, 1)
            let points = visitors.enumerated().map { i, v in CGPoint(x: inset + CGFloat(i) * step, y: floor - 4 - CGFloat(v / peak) * (floor - 14)) }

            LineShape.draw(points, floor: floor, color: Theme.people, width: 2.5, in: context)
            if let last = points.last {
                context.fill(LineShape.circle(last, 8), with: .color(Theme.people.opacity(0.28)))
                context.fill(LineShape.circle(last, 4), with: .color(.white))
            }
            guard sold else { return }
            for (i, r) in revenue.enumerated() where i < points.count {
                if r > 0 {
                    let height = 6 + CGFloat(r / most) * 16
                    let rect = CGRect(x: points[i].x - bar / 2, y: size.height - height, width: bar, height: height)
                    context.fill(UnevenRoundedRectangle(topLeadingRadius: bar / 2, topTrailingRadius: bar / 2).path(in: rect), with: .color(Theme.money))
                } else {
                    context.fill(LineShape.circle(CGPoint(x: points[i].x, y: size.height - 1.5), min(1.5, step / 4)), with: .color(.white.opacity(0.25)))
                }
            }
        }
        .frame(height: Self.height(sold))
    }
}
