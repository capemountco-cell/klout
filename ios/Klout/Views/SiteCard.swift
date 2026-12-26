import SwiftUI

/// One site on one line: who's there, how it's going, and its visitors.
struct SiteRow: View {
    let site: Site
    /// nil while the numbers load.
    let figures: SiteFigures?
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        HStack(spacing: 10) {
            SiteIcon(domain: site.domain, name: site.name)
            VStack(alignment: .leading, spacing: 1) {
                Text(site.name).font(.subheadline.weight(.medium)).foregroundStyle(Theme.ink).lineLimit(1).truncationMode(.middle)
                SiteStatus(site: site)
            }
            Spacer(minLength: 4)
            if let figures, !typeSize.isAccessibilitySize {
                Sparkline(values: Columns.fold(figures.points.map { Double($0.visitors) }, into: 14)).frame(width: 74, height: 26).accessibilityHidden(true)
            }
            if let f = figures?.current {
                VStack(alignment: .trailing, spacing: 1) {
                    Text(Format.count(f.visitors)).font(.callout.weight(.medium)).monospacedDigit().foregroundStyle(Theme.ink).lineLimit(1)
                        .accessibilityLabel("\(Format.count(f.visitors)) visitors")
                    Delta(change: f.change(.visitors, from: figures!.previous))
                }
                .fixedSize().frame(minWidth: 54, alignment: .trailing)
            }
        }
        .cardRow(minHeight: 58)
        .accessibilityElement(children: .combine)
    }
}

/// When the last visit was, in the fewest words.
struct SiteStatus: View {
    let site: Site
    var body: some View {
        let ago = site.lastEventAt.map { Date().timeIntervalSince($0) }
        let now = ago.map { $0 < 300 } == true
        let text = site.lastEventAt.map { now ? "Online now" : $0.formatted(.relative(presentation: .named)) } ?? "No visits yet"
        HStack(spacing: 6) {
            if now { Circle().fill(Theme.positive).frame(width: 6, height: 6) }
            Text(text).quiet().oneLine()
                .accessibilityLabel(now || ago == nil ? text : "Last visit \(text)")
        }
    }
}

/// The site's own favicon, or its first letter.
struct SiteIcon: View {
    let domain: String?
    let name: String
    var size: CGFloat = 28
    var body: some View {
        AsyncImage(url: domain.flatMap { URL(string: "https://\($0)/favicon.ico") }) { $0.resizable().scaledToFit() } placeholder: {
            Text(name.prefix(1).uppercased()).font(.system(size: size / 2, weight: .bold)).foregroundStyle(Color(rgb: 0x111214))
                .frame(width: size, height: size).background(Theme.solid)
        }
        .frame(width: size, height: size)
        .clipShape(RoundedRectangle(cornerRadius: 7, style: .continuous))
        .accessibilityHidden(true)
    }
}
