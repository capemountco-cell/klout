import SwiftUI

/// One site at a glance: its visitors as a line, its revenue as bars.
struct SiteCard: View {
    let site: Site
    let figures: SiteFigures

    var body: some View {
        let f = figures.current, change = f.change(.visitors, from: figures.previous)
        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 12) {
                SiteIcon(site: site)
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
                .frame(height: 64)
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
private struct SiteIcon: View {
    let site: Site
    var body: some View {
        AsyncImage(url: site.domain.flatMap { URL(string: "https://\($0)/favicon.ico") }) { $0.resizable().scaledToFit() } placeholder: {
            Text(site.name.prefix(1).uppercased()).font(.system(size: 16, weight: .bold)).foregroundStyle(.black)
                .frame(width: 32, height: 32).background(.white)
        }
        .frame(width: 32, height: 32)
        .clipShape(RoundedRectangle(cornerRadius: 9, style: .continuous))
        .accessibilityHidden(true)
    }
}

/// Shape only: each series is drawn against its own peak, with no axis.
private struct Sparkline: View {
    let visitors: [Double]
    let revenue: [Double]

    var body: some View {
        Canvas { context, size in
            guard visitors.count > 1 else { return }
            let step = (size.width - 8) / CGFloat(visitors.count - 1)
            let peak = max(visitors.max() ?? 0, 1), most = max(revenue.max() ?? 0, 1)
            let points = visitors.enumerated().map { i, v in CGPoint(x: 4 + CGFloat(i) * step, y: size.height - 4 - CGFloat(v / peak) * (size.height - 10)) }

            var line = Path()
            line.move(to: points[0])
            for (a, b) in zip(points, points.dropFirst()) {
                let middle = (a.x + b.x) / 2
                line.addCurve(to: b, control1: CGPoint(x: middle, y: a.y), control2: CGPoint(x: middle, y: b.y))
            }
            var area = line
            area.addLine(to: CGPoint(x: points[points.count - 1].x, y: size.height))
            area.addLine(to: CGPoint(x: points[0].x, y: size.height))
            area.closeSubpath()
            context.fill(area, with: .color(Theme.people.opacity(0.18)))

            let width = min(max(step * 0.55, 2), 10)
            for (i, r) in revenue.enumerated() where r > 0 && i < points.count {
                let height = max(CGFloat(r / most) * size.height * 0.55, 3)
                let bar = CGRect(x: points[i].x - width / 2, y: size.height - height, width: width, height: height)
                context.fill(Path(roundedRect: bar, cornerRadius: min(2, width / 2)), with: .color(Theme.money))
            }
            context.stroke(line, with: .color(Theme.people), style: StrokeStyle(lineWidth: 2.5, lineCap: .round, lineJoin: .round))
        }
    }
}
