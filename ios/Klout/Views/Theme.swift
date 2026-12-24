import SwiftUI

/// The look: black, frosted panels, solid white for whatever is chosen or is the
/// main action, and Klout's orange only for data and live activity.
enum Theme {
    static let background = Color.black
    static let sheet = Color(rgb: 0x0C0C0D)
    static let ink = Color.white
    static let secondary = Color.white.opacity(0.66)
    static let placeholder = Color.white.opacity(0.5)
    static let panel = Color.white.opacity(0.07)
    static let raised = Color.white.opacity(0.11)
    static let hairline = Color.white.opacity(0.13)
    static let accent = Color(rgb: 0xFF6B3D)
    /// Chart colours: people are always blue, money always orange. Checked for
    /// colour-blind separation and contrast on the dark panels.
    static let people = Color(rgb: 0x4D9BF5)
    static let money = Color(rgb: 0xF4703E)
    static let positive = Color(rgb: 0x5EE0A0)
    static let negative = Color(rgb: 0xFF8585)

    static let radius: CGFloat = 24
    static let gutter: CGFloat = 20
    /// Smallest height of anything tappable.
    static let tap: CGFloat = 48
}

extension Color {
    init(rgb v: UInt32) {
        self.init(red: Double(v >> 16 & 255) / 255, green: Double(v >> 8 & 255) / 255, blue: Double(v & 255) / 255)
    }
}

// MARK: Backdrop

/// Klout's mark, taken from the logo.
struct KMark: Shape {
    func path(in r: CGRect) -> Path {
        let arm: [(CGFloat, CGFloat)] = [(186, 328), (304, 328), (397, 465), (438, 465), (438, 549), (397, 549), (296, 692), (176, 692), (314, 507)]
        let k: [(CGFloat, CGFloat)] = [(467, 328), (563, 328), (563, 465), (632, 465), (725, 328), (843, 328), (716, 507), (854, 692), (734, 692), (632, 549), (563, 549), (563, 692), (467, 692)]
        var p = Path()
        for shape in [arm, k] {
            p.addLines(shape.map { CGPoint(x: r.minX + ($0.0 - 176) / 678 * r.width, y: r.minY + ($0.1 - 328) / 364 * r.height) })
            p.closeSubpath()
        }
        return p
    }
}

/// Black with a slow falloff of light at the top. `hero` adds the giant mark.
struct Backdrop: View {
    var hero = false

    var body: some View {
        GeometryReader { g in
            ZStack {
                Color.black
                glow(Theme.accent, hero ? 0.55 : 0.22, at: UnitPoint(x: 0.95, y: hero ? 0.12 : -0.05), g.size.width * (hero ? 1.25 : 1.0))
                glow(Color(rgb: 0xB0306A), hero ? 0.35 : 0.12, at: UnitPoint(x: 0, y: hero ? 0.35 : 0.05), g.size.width * 0.95)
                if hero {
                    KMark()
                        .fill(LinearGradient(colors: [.white.opacity(0.3), .white.opacity(0.03)], startPoint: .top, endPoint: .bottom))
                        .frame(width: g.size.width * 1.5, height: g.size.width * 0.8)
                        .position(x: g.size.width * 0.66, y: g.size.height * 0.3)
                    LinearGradient(colors: [.clear, .black.opacity(0.75), .black], startPoint: UnitPoint(x: 0.5, y: 0.2), endPoint: UnitPoint(x: 0.5, y: 0.8))
                }
            }
        }
        .ignoresSafeArea()
        .accessibilityHidden(true)
    }

    private func glow(_ color: Color, _ strength: Double, at center: UnitPoint, _ radius: CGFloat) -> some View {
        RadialGradient(colors: [color.opacity(strength), color.opacity(strength * 0.35), .clear], center: center, startRadius: 0, endRadius: radius)
    }
}

// MARK: Text

/// Small spaced capitals above a headline or a field.
struct Eyebrow: View {
    let text: String
    init(_ text: String) { self.text = text }
    var body: some View {
        Text(text.uppercased()).font(.footnote.weight(.semibold)).tracking(1.8).foregroundStyle(Theme.secondary)
            .accessibilityLabel(text)
    }
}

/// A two-tone headline: the second part sits back in grey.
struct Headline: View {
    let first: String
    var second = ""
    var body: some View {
        (Text(first).foregroundStyle(Theme.ink) + Text(second).foregroundStyle(Color.white.opacity(0.55)))
            .font(.largeTitle.weight(.semibold)).tracking(-0.6)
            .fixedSize(horizontal: false, vertical: true)
            .accessibilityAddTraits(.isHeader)
    }
}

struct SectionTitle: View {
    let text: String
    init(_ text: String) { self.text = text }
    var body: some View {
        Text(text).font(.title3.weight(.semibold)).foregroundStyle(Theme.ink).accessibilityAddTraits(.isHeader)
    }
}

// MARK: Panels

extension View {
    func panel(padding: CGFloat = 20) -> some View {
        self.padding(padding)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Theme.panel, in: RoundedRectangle(cornerRadius: Theme.radius, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: Theme.radius, style: .continuous).strokeBorder(Theme.hairline, lineWidth: 1))
    }

    /// A failed action, explained in an alert.
    func errorAlert(_ message: Binding<String?>) -> some View {
        alert("That didn't work", isPresented: Binding(get: { message.wrappedValue != nil }, set: { if !$0 { message.wrappedValue = nil } })) {
            Button("OK", role: .cancel) {}
        } message: { Text(message.wrappedValue ?? "") }
    }

    /// Keeps one main action in thumb reach, above a fade to black.
    func bottomAction<A: View>(@ViewBuilder _ action: () -> A) -> some View {
        let button = action()
        return safeAreaInset(edge: .bottom, spacing: 0) {
            button
                .padding(.horizontal, Theme.gutter).padding(.top, 20).padding(.bottom, 12)
                .background(LinearGradient(colors: [.black.opacity(0), .black.opacity(0.92)], startPoint: .top, endPoint: UnitPoint(x: 0.5, y: 0.45)).ignoresSafeArea())
        }
    }
}

struct Notice: View {
    let icon: String
    let text: String
    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 12) {
            Image(systemName: icon).foregroundStyle(Theme.accent)
            Text(text).foregroundStyle(Theme.ink)
        }
        .font(.callout)
        .panel(padding: 16)
        .accessibilityElement(children: .combine)
    }
}

/// A number and what it is.
struct Fact: View {
    let label: String
    let value: String
    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(value).font(.title2.weight(.semibold)).monospacedDigit().foregroundStyle(Theme.ink).lineLimit(1).minimumScaleFactor(0.6)
            Text(label).font(.subheadline).foregroundStyle(Theme.secondary).lineLimit(2)
        }
        .panel(padding: 18)
        .accessibilityElement(children: .combine)
    }
}

struct LabeledRow: View {
    let label: String
    let value: String
    var body: some View {
        HStack(spacing: 16) {
            Text(label).foregroundStyle(Theme.secondary)
            Spacer(minLength: 0)
            Text(value).foregroundStyle(Theme.ink).multilineTextAlignment(.trailing)
        }
        .font(.body)
        .frame(minHeight: 56)
        .accessibilityElement(children: .combine)
    }
}

struct Hairline: View {
    var body: some View { Rectangle().fill(Theme.hairline).frame(height: 1) }
}

// MARK: Controls

struct PillButton: ButtonStyle {
    enum Kind { case primary, secondary, danger }
    var kind = Kind.primary
    @Environment(\.isEnabled) private var enabled

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.body.weight(.semibold))
            .foregroundStyle(kind == .primary ? Color.black : kind == .danger ? Theme.negative : Theme.ink)
            .multilineTextAlignment(.center)
            .padding(.horizontal, 24)
            .frame(maxWidth: .infinity, minHeight: 56)
            .background(kind == .primary ? Color.white : kind == .danger ? Theme.negative.opacity(0.13) : Theme.raised, in: Capsule())
            .overlay { if kind != .primary { Capsule().strokeBorder(kind == .danger ? Theme.negative.opacity(0.3) : Theme.hairline, lineWidth: 1) } }
            .contentShape(Capsule())
            .opacity(enabled ? 1 : 0.4)
            // Nothing shows through a button that's switched off.
            .background(enabled ? .clear : .black, in: Capsule())
            .scaleEffect(configuration.isPressed ? 0.98 : 1)
            .animation(.easeOut(duration: 0.15), value: configuration.isPressed)
    }
}

/// Darkens slightly and shrinks while pressed; for whole cards.
struct PressableCard: ButtonStyle {
    @Environment(\.isEnabled) private var enabled
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .opacity(!enabled ? 0.4 : configuration.isPressed ? 0.75 : 1)
            .scaleEffect(configuration.isPressed ? 0.985 : 1)
            .animation(.easeOut(duration: 0.15), value: configuration.isPressed)
    }
}

struct CircleButton: View {
    let icon: String
    let label: String
    var tint = Theme.ink
    let action: () -> Void
    var body: some View {
        Button(action: action) {
            Image(systemName: icon).font(.body.weight(.semibold)).foregroundStyle(tint)
                .frame(width: Theme.tap, height: Theme.tap)
                .background(Theme.raised, in: Circle())
                .overlay(Circle().strokeBorder(Theme.hairline, lineWidth: 1))
                .contentShape(Circle())
        }
        .buttonStyle(PressableCard())
        .accessibilityLabel(label)
    }
}

/// Pick one. The choice turns solid white.
struct Chips<T: Hashable>: View {
    let options: [(value: T, label: String)]
    @Binding var selection: T
    /// Scrolls sideways instead of sharing the width.
    var scrolls = false

    var body: some View {
        Group {
            if scrolls {
                ScrollViewReader { proxy in
                    ScrollView(.horizontal) { row.padding(.horizontal, Theme.gutter) }
                        .scrollIndicators(.hidden)
                        .padding(.horizontal, -Theme.gutter)
                        .onAppear { proxy.scrollTo(selection, anchor: .center) }
                }
            } else { row }
        }
        .sensoryFeedback(.selection, trigger: selection)
    }

    private var row: some View {
        HStack(spacing: 8) {
            ForEach(options, id: \.value) { o in
                let on = o.value == selection
                Button { selection = o.value } label: {
                    Text(o.label).font(.callout.weight(.semibold)).lineLimit(1)
                        .foregroundStyle(on ? Color.black : Theme.ink)
                        .padding(.horizontal, scrolls ? 20 : 8)
                        .frame(maxWidth: scrolls ? nil : .infinity, minHeight: Theme.tap)
                        .background(on ? Color.white : Theme.panel, in: Capsule())
                        .overlay { if !on { Capsule().strokeBorder(Theme.hairline, lineWidth: 1) } }
                        .contentShape(Capsule())
                }
                .buttonStyle(PressableCard())
                .accessibilityAddTraits(on ? .isSelected : [])
                .id(o.value)
            }
        }
    }
}

/// A switch whose whole row can be tapped.
struct RowToggle: ToggleStyle {
    func makeBody(configuration: Configuration) -> some View {
        let on = configuration.isOn
        Button { configuration.isOn.toggle() } label: {
            HStack(spacing: 16) {
                configuration.label.frame(maxWidth: .infinity, alignment: .leading)
                Capsule().fill(on ? Theme.accent : Color.white.opacity(0.2))
                    .frame(width: 58, height: 34)
                    .overlay(alignment: on ? .trailing : .leading) { Circle().fill(.white).padding(3) }
                    .animation(.snappy(duration: 0.2), value: on)
            }
            .frame(minHeight: 56)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .sensoryFeedback(.selection, trigger: on)
        .accessibilityRepresentation {
            Toggle(isOn: configuration.$isOn) { configuration.label }.toggleStyle(.switch)
        }
    }
}

struct BigStepper: View {
    let title: String
    @Binding var value: Int
    let range: ClosedRange<Int>
    var body: some View {
        HStack(spacing: 10) {
            Text(title).font(.body).foregroundStyle(Theme.ink).frame(maxWidth: .infinity, alignment: .leading)
            CircleButton(icon: "minus", label: "Fewer") { value = max(range.lowerBound, value - 1) }.disabled(value <= range.lowerBound)
            CircleButton(icon: "plus", label: "More") { value = min(range.upperBound, value + 1) }.disabled(value >= range.upperBound)
        }
        .frame(minHeight: 60)
        .sensoryFeedback(.selection, trigger: value)
    }
}

struct GlassField: View {
    let label: String
    let prompt: String
    @Binding var text: String
    var id = ""
    @FocusState private var focused: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Eyebrow(label).accessibilityHidden(true)
            TextField(label, text: $text, prompt: Text(prompt).foregroundStyle(Theme.placeholder))
                .font(.body).foregroundStyle(Theme.ink).tint(Theme.accent)
                .focused($focused)
                .accessibilityIdentifier(id)
                .padding(.horizontal, 20)
                .frame(minHeight: 58)
                .background(Theme.panel, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: 20, style: .continuous).strokeBorder(focused ? Color.white.opacity(0.5) : Theme.hairline, lineWidth: 1))
                .contentShape(Rectangle())
                .onTapGesture { focused = true }
        }
    }
}

/// Opens a full list, with search when it is long.
struct PickRow<T: Hashable>: View {
    let label: String
    let options: [(value: T, label: String)]
    @Binding var selection: T
    @State private var open = false
    @State private var search = ""

    var body: some View {
        Button { search = ""; open = true } label: {
            HStack(spacing: 12) {
                Text(label).foregroundStyle(Theme.secondary)
                Spacer(minLength: 0)
                Text(options.first { $0.value == selection }?.label ?? "Choose").foregroundStyle(Theme.ink).lineLimit(1)
                Image(systemName: "chevron.up.chevron.down").font(.footnote.weight(.semibold)).foregroundStyle(Theme.secondary)
            }
            .font(.body)
            .frame(minHeight: 58)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .sheet(isPresented: $open) { list }
    }

    private var list: some View {
        NavigationStack {
            List(options.filter { search.isEmpty || $0.label.localizedCaseInsensitiveContains(search) }, id: \.value) { o in
                Button { selection = o.value; open = false } label: {
                    HStack {
                        Text(o.label).font(.body).foregroundStyle(Theme.ink)
                        Spacer()
                        if o.value == selection { Image(systemName: "checkmark").font(.body.weight(.semibold)).foregroundStyle(Theme.accent) }
                    }
                    .frame(minHeight: Theme.tap).contentShape(Rectangle())
                }
                .listRowBackground(Theme.panel)
            }
            .scrollContentBackground(.hidden)
            .background(Theme.sheet)
            .modifier(SearchWhen(on: options.count > 12, text: $search))
            .navigationTitle(label).navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Close") { open = false }.tint(.white) } }
        }
    }
}

private struct SearchWhen: ViewModifier {
    let on: Bool
    @Binding var text: String
    func body(content: Content) -> some View {
        if on { content.searchable(text: $text, placement: .navigationBarDrawer(displayMode: .always)) } else { content }
    }
}

// MARK: Lists

/// Rows ranked by size, each with a bar in proportion to the largest.
struct BarList: View {
    struct Row: Identifiable { let id: String; let label: String; let value: Int }
    let rows: [Row]
    let empty: String
    /// Makes each row a button.
    var open: ((Row) -> Void)?

    var body: some View {
        if rows.isEmpty {
            Text(empty).font(.callout).foregroundStyle(Theme.secondary).padding(.vertical, 8)
        } else {
            let top = max(rows.map(\.value).max() ?? 1, 1)
            VStack(spacing: 6) {
                ForEach(rows) { row in
                    if let open {
                        Button { open(row) } label: { line(row, top) }.buttonStyle(PressableCard())
                            .accessibilityHint("Opens the page").accessibilityIdentifier("page")
                    } else { line(row, top) }
                }
            }
        }
    }

    private func line(_ row: Row, _ top: Int) -> some View {
        HStack {
            Text(row.label).lineLimit(1).truncationMode(.middle)
            Spacer(minLength: 12)
            Text(Format.count(row.value)).monospacedDigit().fontWeight(.semibold)
            if open != nil { Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(Theme.secondary) }
        }
        .font(.body)
        .foregroundStyle(Theme.ink)
        .padding(.horizontal, 14)
        .frame(minHeight: Theme.tap)
        .background(alignment: .leading) {
            GeometryReader { g in
                RoundedRectangle(cornerRadius: 12, style: .continuous).fill(Theme.people.opacity(0.32))
                    .frame(width: max(12, g.size.width * CGFloat(row.value) / CGFloat(top)))
            }
        }
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
    }
}
