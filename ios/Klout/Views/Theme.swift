import SwiftUI

/// The web app's design tokens. Greys do the structural work; blue is kept for
/// what is live, charted or tappable.
enum Theme {
    static let background = dynamic(0xFBFBFD, 0x000000)
    static let card = dynamic(0xFFFFFF, 0x1C1C1E)
    static let fill = dynamic(0xF5F5F7, 0x2C2C2E)
    static let hairline = dynamic(0xD2D2D7, 0x38383A)
    static let ink = dynamic(0x1D1D1F, 0xF5F5F7)
    static let secondary = dynamic(0x6E6E73, 0x98989D)
    static let accent = dynamic(0x0071E3, 0x2997FF)
    static let accentSoft = dynamic(0xE8F1FC, 0x12273D)
    static let negative = dynamic(0xD70015, 0xFF6961)
    static let bar = dynamic(0xE8E8ED, 0x3A3A3C)
    static let onInk = dynamic(0xFFFFFF, 0x1D1D1F)
    static let radius: CGFloat = 16

    private static func dynamic(_ light: UInt32, _ dark: UInt32) -> Color {
        func color(_ v: UInt32) -> UIColor {
            UIColor(red: CGFloat(v >> 16 & 255) / 255, green: CGFloat(v >> 8 & 255) / 255, blue: CGFloat(v & 255) / 255, alpha: 1)
        }
        return Color(UIColor { $0.userInterfaceStyle == .dark ? color(dark) : color(light) })
    }
}

extension View {
    func card(padding: CGFloat = 16) -> some View {
        self.padding(padding)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Theme.card, in: RoundedRectangle(cornerRadius: Theme.radius, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: Theme.radius, style: .continuous).strokeBorder(Theme.hairline, lineWidth: 0.5))
    }

    /// A failed action, explained in an alert.
    func errorAlert(_ message: Binding<String?>) -> some View {
        alert("That didn't work", isPresented: Binding(get: { message.wrappedValue != nil }, set: { if !$0 { message.wrappedValue = nil } })) {
            Button("OK", role: .cancel) {}
        } message: { Text(message.wrappedValue ?? "") }
    }
}

struct PrimaryButton: ButtonStyle {
    @Environment(\.isEnabled) private var enabled
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.body.weight(.semibold))
            .foregroundStyle(Theme.onInk)
            .frame(maxWidth: .infinity, minHeight: 50)
            .background(Theme.ink, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
            .opacity(!enabled ? 0.35 : configuration.isPressed ? 0.75 : 1)
    }
}

struct SectionTitle: View {
    let text: String
    init(_ text: String) { self.text = text }
    var body: some View {
        Text(text).font(.headline).foregroundStyle(Theme.ink).accessibilityAddTraits(.isHeader)
    }
}

struct Notice: View {
    let icon: String
    let text: String
    var body: some View {
        Label(text, systemImage: icon)
            .font(.subheadline)
            .foregroundStyle(Theme.ink)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(12)
            .background(Theme.fill, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
    }
}

/// Rows ranked by size, each with a bar in proportion to the largest.
struct BarList: View {
    struct Row: Identifiable { let id: String; let label: String; let value: Int }
    let rows: [Row]
    let empty: String

    var body: some View {
        if rows.isEmpty {
            Text(empty).font(.subheadline).foregroundStyle(Theme.secondary).padding(.vertical, 8)
        } else {
            let top = max(rows.map(\.value).max() ?? 1, 1)
            VStack(spacing: 4) {
                ForEach(rows) { row in
                    HStack {
                        Text(row.label).lineLimit(1).truncationMode(.middle)
                        Spacer(minLength: 12)
                        Text(Format.count(row.value)).monospacedDigit().fontWeight(.medium)
                    }
                    .font(.subheadline)
                    .foregroundStyle(Theme.ink)
                    .padding(.horizontal, 10)
                    .frame(minHeight: 36)
                    .background(alignment: .leading) {
                        GeometryReader { g in
                            RoundedRectangle(cornerRadius: 6, style: .continuous).fill(Theme.bar)
                                .frame(width: max(6, g.size.width * CGFloat(row.value) / CGFloat(top)))
                        }
                    }
                    .accessibilityElement(children: .combine)
                }
            }
        }
    }
}
