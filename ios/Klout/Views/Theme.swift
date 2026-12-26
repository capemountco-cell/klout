import SwiftUI

/// The look: near-black ground, charcoal cards with a thin edge, compact rows.
/// Colour is kept for figures and for what went up or down.
enum Theme {
    static let background = Color(rgb: 0x0B0C0E)
    static let sheet = Color(rgb: 0x101113)
    static let ink = Color(rgb: 0xF4F5F6)
    static let secondary = Color(rgb: 0x9DA0A6)
    static let placeholder = Color(rgb: 0x85888E)
    static let cardTop = Color(rgb: 0x191A1D)
    static let cardBottom = Color(rgb: 0x141518)
    /// Around cards, and between rows inside them.
    static let edge = Color(rgb: 0x2A2C31)
    static let line = Color(rgb: 0x24262A)
    /// Chips, tiles and whatever is picked.
    static let raised = Color(rgb: 0x24262A)
    static let picked = Color(rgb: 0x303338)
    static let control = Color(rgb: 0x1D1F22)
    static let controlEdge = Color(rgb: 0x33363B)
    static let well = Color(rgb: 0x0D0E10)
    static let solid = Color(rgb: 0xECEDEF)
    /// Chart colours: people are always blue, money always orange.
    static let people = Color(rgb: 0x5B8DEF)
    static let money = Color(rgb: 0xF0884A)
    static let positive = Color(rgb: 0x5FCB8F)
    static let negative = Color(rgb: 0xF2796F)
    static let warning = Color(rgb: 0xE0B044)
    /// A day or check with nothing in it.
    static let empty = Color(rgb: 0x3A3D42)
    /// Lines that carry no number of their own, on a card.
    static let muted = Color(rgb: 0x5A5D62)

    static let radius: CGFloat = 14
    static let gutter: CGFloat = 12
    /// Smallest height of anything tappable. Buttons look smaller than they are.
    static let tap: CGFloat = 44
}

extension Color {
    init(rgb v: UInt32) {
        self.init(red: Double(v >> 16 & 255) / 255, green: Double(v >> 8 & 255) / 255, blue: Double(v & 255) / 255)
    }
}

// MARK: Text

/// A page's title: always one line.
struct Headline: View {
    let text: String
    init(_ text: String) { self.text = text }
    var body: some View {
        Text(text).font(.title3.weight(.semibold)).tracking(-0.2).foregroundStyle(Theme.ink).oneLine()
            .accessibilityAddTraits(.isHeader)
    }
}

extension View {
    /// Shrinks a little before it would wrap or be cut off.
    func oneLine() -> some View { lineLimit(1).minimumScaleFactor(0.6) }

    /// Small grey text beside or under something.
    func quiet() -> some View { font(.footnote).foregroundStyle(Theme.secondary) }
}

/// Green up, red down, grey for no change.
struct Delta: View {
    let change: Double?
    var body: some View {
        if let change {
            Text(Format.change(change)).font(.footnote.weight(.medium)).monospacedDigit()
                .foregroundStyle(change > 0 ? Theme.positive : change < 0 ? Theme.negative : Theme.secondary)
                .accessibilityLabel("\(Format.change(change)) vs. the period before")
        }
    }
}

// MARK: Cards

extension View {
    func panel(padding: CGFloat = 14) -> some View {
        let shape = RoundedRectangle(cornerRadius: Theme.radius, style: .continuous)
        return self.padding(padding)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(LinearGradient(colors: [Theme.cardTop, Theme.cardBottom], startPoint: .top, endPoint: .bottom), in: shape)
            .clipShape(shape)
            .overlay(shape.strokeBorder(Theme.edge, lineWidth: 1).allowsHitTesting(false))
    }

    /// A failed action, explained in an alert.
    func errorAlert(_ message: Binding<String?>) -> some View {
        alert("That didn't work", isPresented: Binding(get: { message.wrappedValue != nil }, set: { if !$0 { message.wrappedValue = nil } })) {
            Button("OK", role: .cancel) {}
        } message: { Text(message.wrappedValue ?? "") }
    }
}

/// A card's top line: what it is, how many, and one thing to do.
struct CardHeader<Trailing: View>: View {
    let title: String
    var count: Int?
    @ViewBuilder let trailing: Trailing

    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: 8) {
                Text(title).font(.subheadline.weight(.semibold)).foregroundStyle(Theme.ink).oneLine().accessibilityAddTraits(.isHeader)
                if let count { Chip(Format.count(count)) }
                Spacer(minLength: 8)
                trailing
            }
            .padding(.horizontal, 14).frame(minHeight: 44)
            Hairline()
        }
    }
}

extension CardHeader where Trailing == EmptyView {
    init(title: String, count: Int? = nil) { self.init(title: title, count: count) { EmptyView() } }
}

/// The quiet last line of a card.
struct CardFooter<Content: View>: View {
    @ViewBuilder let content: Content
    var body: some View {
        VStack(spacing: 0) {
            Hairline()
            HStack(spacing: 8) { content }.quiet().monospacedDigit()
                .padding(.horizontal, 14).padding(.vertical, 8)
                .frame(maxWidth: .infinity, minHeight: 36, alignment: .leading)
        }
    }
}

/// A small value in a box.
struct Chip: View {
    let text: String
    var color: Color?
    init(_ text: String, color: Color? = nil) { (self.text, self.color) = (text, color) }
    var body: some View {
        Text(text).font(.footnote.weight(.medium)).monospacedDigit().foregroundStyle(color ?? Theme.ink).lineLimit(1)
            .padding(.horizontal, 7).padding(.vertical, 3)
            .background(color?.opacity(0.17) ?? Theme.raised, in: RoundedRectangle(cornerRadius: 6, style: .continuous))
    }
}

/// An icon in a tinted square.
struct Tile: View {
    let icon: String
    var color = Theme.secondary
    var body: some View {
        Image(systemName: icon).font(.system(size: 13, weight: .semibold)).foregroundStyle(color)
            .frame(width: 28, height: 28)
            .background(color == Theme.secondary ? Theme.raised : color.opacity(0.17), in: RoundedRectangle(cornerRadius: 7, style: .continuous))
            .accessibilityHidden(true)
    }
}

/// Something is happening right now.
struct LivePill: View {
    let text: String
    var body: some View {
        HStack(spacing: 6) {
            Circle().fill(Theme.positive).frame(width: 6, height: 6)
            Text(text).font(.footnote.weight(.medium)).monospacedDigit().foregroundStyle(Theme.positive).lineLimit(1)
        }
        .fixedSize().dynamicTypeSize(...DynamicTypeSize.xxLarge)
        .padding(.horizontal, 9).padding(.vertical, 4)
        .background(Theme.positive.opacity(0.17), in: RoundedRectangle(cornerRadius: 7, style: .continuous))
        .accessibilityElement(children: .combine)
    }
}

struct Notice: View {
    let icon: String
    let text: String
    var body: some View {
        HStack(alignment: .top, spacing: 11) {
            Tile(icon: icon, color: Theme.warning)
            Text(text).font(.subheadline).foregroundStyle(Theme.ink).padding(.top, 4)
        }
        .banner()
        .accessibilityElement(children: .combine)
    }
}

extension View {
    /// Amber, for what needs attention.
    func banner() -> some View {
        let shape = RoundedRectangle(cornerRadius: Theme.radius, style: .continuous)
        return padding(14).frame(maxWidth: .infinity, alignment: .leading)
            .background(Color(rgb: 0x1C1610), in: shape)
            .overlay(shape.strokeBorder(Color(rgb: 0x4A3418), lineWidth: 1).allowsHitTesting(false))
    }
}

/// A row of a card that opens in place.
struct Fold<Detail: View, Content: View>: View {
    let icon: String
    var color = Theme.secondary
    let title: String
    let id: String
    @ViewBuilder let detail: Detail
    @ViewBuilder let content: Content
    @State private var open = false

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Button { withAnimation(.snappy) { open.toggle() } } label: {
                HStack(spacing: 10) {
                    Tile(icon: icon, color: color)
                    Text(title).font(.subheadline.weight(.medium)).foregroundStyle(Theme.ink).fixedSize()
                    Spacer(minLength: 8)
                    detail
                    Image(systemName: "chevron.down").font(.caption.weight(.semibold)).foregroundStyle(Theme.secondary)
                        .rotationEffect(.degrees(open ? 180 : 0)).frame(width: 14)
                }
                .cardRow(minHeight: 46)
            }
            .buttonStyle(RowStyle())
            .accessibilityElement(children: .combine)
            .accessibilityValue(open ? "Open" : "Closed")
            .accessibilityIdentifier(id)
            if open { VStack(alignment: .leading, spacing: 10) { content }.padding(.horizontal, 14).padding(.top, 4).padding(.bottom, 14) }
        }
    }
}

struct Hairline: View {
    var body: some View { Rectangle().fill(Theme.line).frame(height: 1) }
}

extension View {
    /// One line of a card. Lights up a little inside its edges when pressed.
    func cardRow(minHeight: CGFloat = 44) -> some View {
        padding(.horizontal, 14).frame(maxWidth: .infinity, minHeight: minHeight, alignment: .leading).contentShape(Rectangle())
    }
}

// MARK: Controls

struct RowStyle: ButtonStyle {
    @Environment(\.isEnabled) private var enabled
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .background { if configuration.isPressed { RoundedRectangle(cornerRadius: 9, style: .continuous).fill(Theme.raised).padding(.horizontal, 4) } }
            .opacity(enabled ? 1 : 0.4)
    }
}

/// Looks 36 points tall and answers on 44.
struct BoxButton: ButtonStyle {
    enum Kind { case primary, secondary, danger }
    var kind = Kind.primary
    /// Fills the width instead of fitting its words.
    var wide = false
    @Environment(\.isEnabled) private var enabled

    func makeBody(configuration: Configuration) -> some View {
        let shape = RoundedRectangle(cornerRadius: 9, style: .continuous)
        configuration.label
            .font(.subheadline.weight(kind == .primary ? .semibold : .medium))
            .foregroundStyle(kind == .primary ? Color(rgb: 0x111214) : kind == .danger ? Theme.negative : Theme.ink)
            .lineLimit(1)
            .padding(.horizontal, 14)
            .frame(maxWidth: wide ? .infinity : nil, minHeight: 36)
            .background(kind == .primary ? Theme.solid : Theme.control, in: shape)
            .overlay { if kind != .primary { shape.strokeBorder(Theme.controlEdge, lineWidth: 1) } }
            .opacity(!enabled ? 0.4 : configuration.isPressed ? 0.75 : 1)
            .frame(minWidth: Theme.tap, minHeight: Theme.tap)
            .contentShape(Rectangle())
    }
}

/// For whole cards and links: dims while pressed.
struct PressableCard: ButtonStyle {
    @Environment(\.isEnabled) private var enabled
    func makeBody(configuration: Configuration) -> some View {
        configuration.label.opacity(!enabled ? 0.4 : configuration.isPressed ? 0.7 : 1)
    }
}

/// The square around an icon button.
struct IconBox: View {
    let icon: String
    var tint = Theme.ink
    var body: some View {
        let shape = RoundedRectangle(cornerRadius: 9, style: .continuous)
        Image(systemName: icon).font(.system(size: 15, weight: .medium)).foregroundStyle(tint)
            .frame(width: 34, height: 34)
            .background(Theme.control, in: shape)
            .overlay(shape.strokeBorder(Theme.controlEdge, lineWidth: 1))
            .frame(width: Theme.tap, height: Theme.tap)
            .contentShape(Rectangle())
    }
}

struct IconButton: View {
    let icon: String
    let label: String
    var tint = Theme.ink
    let action: () -> Void
    var body: some View {
        Button(action: action) { IconBox(icon: icon, tint: tint) }.buttonStyle(PressableCard()).accessibilityLabel(label)
    }
}

/// An icon alone, for stepping back and forth.
struct ArrowButton: View {
    let icon: String
    let label: String
    let action: () -> Void
    var body: some View {
        Button(action: action) {
            Image(systemName: icon).font(.system(size: 14, weight: .semibold)).foregroundStyle(Theme.ink)
                .frame(width: Theme.tap, height: Theme.tap).contentShape(Rectangle())
        }
        .buttonStyle(PressableCard()).accessibilityLabel(label)
    }
}

/// Words at the end of a card's top line.
struct HeaderLink: View {
    let text: String
    init(_ text: String) { self.text = text }
    var body: some View {
        Text(text).font(.subheadline).foregroundStyle(Theme.secondary).lineLimit(1)
            .frame(minWidth: Theme.tap, minHeight: Theme.tap, alignment: .trailing).contentShape(Rectangle())
    }
}

/// The current choice of a menu.
struct MenuLabel: View {
    let text: String
    init(_ text: String) { self.text = text }
    var body: some View {
        HStack(spacing: 5) {
            Text(text)
            Image(systemName: "chevron.down").font(.caption2.weight(.semibold)).foregroundStyle(Theme.secondary)
        }
        .font(.subheadline).foregroundStyle(Theme.ink).lineLimit(1)
        .frame(minWidth: Theme.tap, minHeight: Theme.tap, alignment: .trailing).contentShape(Rectangle())
    }
}

extension Period {
    var name: String { isDay ? short : "Last \(days) days" }
    var short: String { self == .today ? "Today" : self == .yesterday ? "Yesterday" : "\(days) days" }
}

/// Which days the figures cover.
struct PeriodMenu: View {
    @Environment(AppModel.self) private var model
    var body: some View {
        @Bindable var model = model
        Menu {
            Picker("Period", selection: $model.period) { ForEach(Period.allCases, id: \.self) { Text($0.name).tag($0) } }
        } label: { MenuLabel(model.period.short) }
            .accessibilityLabel("Period, \(model.period.name.lowercased())")
    }
}

/// Pick one, side by side in a thin frame.
struct Segments<T: Hashable>: View {
    struct Option { let value: T; let label: String; var id = "" }
    let options: [Option]
    @Binding var selection: T
    /// Without a frame and spread out, for the top of a card.
    var bare = false

    var body: some View {
        HStack(spacing: 0) {
            ForEach(options, id: \.value) { o in
                if bare, o.value != options.first?.value { Spacer(minLength: 0) }
                let on = o.value == selection
                Button { selection = o.value } label: {
                    Text(o.label).font(.subheadline.weight(.medium)).foregroundStyle(on ? Theme.ink : Theme.secondary).oneLine()
                        .padding(.horizontal, bare ? 6 : 11)
                        .frame(minHeight: 30)
                        .background(on ? Theme.picked : .clear, in: RoundedRectangle(cornerRadius: 7, style: .continuous))
                        .frame(minWidth: Theme.tap, minHeight: Theme.tap)
                        .contentShape(Rectangle())
                }
                .buttonStyle(PressableCard())
                .accessibilityAddTraits(on ? .isSelected : [])
                .accessibilityIdentifier(o.id)
            }
        }
        .padding(.horizontal, bare ? 0 : 3)
        // The largest sizes would push the choices off the screen.
        .dynamicTypeSize(...DynamicTypeSize.xxLarge)
        .background {
            if !bare {
                RoundedRectangle(cornerRadius: 10, style: .continuous).fill(Theme.well)
                    .overlay(RoundedRectangle(cornerRadius: 10, style: .continuous).strokeBorder(Theme.edge, lineWidth: 1))
                    .padding(.vertical, 4)
            }
        }
        .sensoryFeedback(.selection, trigger: selection)
    }
}

/// An icon, what it does and a switch. The whole row can be tapped.
struct SwitchRow: ToggleStyle {
    let icon: String
    var color = Theme.secondary
    let detail: String

    func makeBody(configuration: Configuration) -> some View {
        let on = configuration.isOn
        Button { configuration.isOn.toggle() } label: {
            HStack(spacing: 10) {
                Tile(icon: icon, color: color)
                VStack(alignment: .leading, spacing: 1) {
                    configuration.label.font(.subheadline.weight(.medium)).foregroundStyle(Theme.ink)
                    Text(detail).quiet().multilineTextAlignment(.leading)
                }
                Spacer(minLength: 8)
                Capsule().fill(on ? Color(rgb: 0x3E9B69) : Theme.empty)
                    .frame(width: 44, height: 26)
                    .overlay(alignment: on ? .trailing : .leading) { Circle().fill(.white).padding(2) }
                    .animation(.snappy(duration: 0.2), value: on)
            }
            .cardRow(minHeight: 56)
        }
        .buttonStyle(RowStyle())
        .sensoryFeedback(.selection, trigger: on)
        .accessibilityRepresentation {
            Toggle(isOn: configuration.$isOn) { configuration.label }.toggleStyle(.switch).accessibilityHint(detail)
        }
    }
}

/// How far a keyword has to move before you're told.
struct AlertStepper: View {
    @Binding var value: Int
    private let range = 1...30
    var body: some View {
        let shape = RoundedRectangle(cornerRadius: 9, style: .continuous)
        HStack(spacing: 10) {
            Tile(icon: "bell.fill", color: Theme.people)
            VStack(alignment: .leading, spacing: 1) {
                Text("Alert me").font(.subheadline.weight(.medium)).foregroundStyle(Theme.ink)
                Text("Moves \(value) \(value == 1 ? "place" : "places")").quiet()
            }
            Spacer(minLength: 8)
            HStack(spacing: 0) {
                ArrowButton(icon: "minus", label: "Fewer") { value = max(range.lowerBound, value - 1) }.disabled(value <= range.lowerBound)
                Text("\(value)").font(.subheadline.weight(.medium)).monospacedDigit().foregroundStyle(Theme.ink).frame(minWidth: 34, minHeight: Theme.tap)
                    .overlay { HStack { Theme.controlEdge.frame(width: 1); Spacer(); Theme.controlEdge.frame(width: 1) } }
                ArrowButton(icon: "plus", label: "More") { value = min(range.upperBound, value + 1) }.disabled(value >= range.upperBound)
            }
            .background(Theme.control, in: shape)
            .overlay(shape.strokeBorder(Theme.controlEdge, lineWidth: 1).allowsHitTesting(false))
        }
        .cardRow(minHeight: 56)
        .sensoryFeedback(.selection, trigger: value)
    }
}

/// A label and its field on one line, or above it when the text is large.
struct FormRow<Content: View>: View {
    let label: String
    @ViewBuilder let content: Content
    @Environment(\.dynamicTypeSize) private var typeSize
    var body: some View {
        let layout = typeSize.isAccessibilitySize ? AnyLayout(VStackLayout(alignment: .leading, spacing: 6)) : AnyLayout(HStackLayout(spacing: 10))
        layout {
            Text(label).font(.subheadline).foregroundStyle(Theme.secondary).oneLine()
                .frame(width: typeSize.isAccessibilitySize ? nil : 88, alignment: .leading).accessibilityHidden(true)
            content
        }
        .padding(.horizontal, 14).padding(.vertical, 3)
    }
}

struct FieldRow: View {
    let label: String
    let prompt: String
    @Binding var text: String
    var id = ""
    @FocusState private var focused: Bool

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: 9, style: .continuous)
        FormRow(label: label) {
            TextField(label, text: $text, prompt: Text(prompt).foregroundStyle(Theme.placeholder))
                .font(.callout).foregroundStyle(Theme.ink).tint(Theme.people)
                .focused($focused)
                .accessibilityIdentifier(id)
                .padding(.horizontal, 12)
                .frame(minHeight: Theme.tap)
                // Only the space around the text: iOS handles taps on the text itself.
                .background { shape.fill(Theme.well).onTapGesture { focused = true } }
                .overlay { shape.strokeBorder(focused ? Theme.people : Theme.controlEdge, lineWidth: 1).allowsHitTesting(false) }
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
        let chosen = options.first { $0.value == selection }?.label ?? "Choose"
        let shape = RoundedRectangle(cornerRadius: 9, style: .continuous)
        FormRow(label: label) {
            Button { search = ""; open = true } label: {
                HStack(spacing: 8) {
                    Text(chosen).font(.callout).foregroundStyle(Theme.ink).lineLimit(1)
                    Spacer(minLength: 0)
                    Image(systemName: "chevron.down").font(.caption.weight(.semibold)).foregroundStyle(Theme.secondary)
                }
                .padding(.horizontal, 12)
                .frame(minHeight: Theme.tap)
                .background(Theme.control, in: shape)
                .overlay(shape.strokeBorder(Theme.controlEdge, lineWidth: 1))
                .contentShape(Rectangle())
            }
            .buttonStyle(PressableCard())
            .accessibilityLabel("\(label), \(chosen)")
        }
        .sheet(isPresented: $open) { list }
    }

    private var list: some View {
        NavigationStack {
            List(options.filter { search.isEmpty || $0.label.localizedCaseInsensitiveContains(search) }, id: \.value) { o in
                Button { selection = o.value; open = false } label: {
                    HStack {
                        Text(o.label).font(.subheadline).foregroundStyle(Theme.ink)
                        Spacer()
                        if o.value == selection { Image(systemName: "checkmark").font(.subheadline.weight(.semibold)).foregroundStyle(Theme.people) }
                    }
                    .frame(minHeight: 32).contentShape(Rectangle())
                }
                .listRowBackground(Theme.cardTop)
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

/// Rows ranked by size, each with a thin bar in proportion to the largest.
struct BarList: View {
    struct Row: Identifiable { let id: String; let label: String; let value: Int }
    let rows: [Row]
    let empty: String
    var icon: (Row) -> (name: String, color: Color) = { _ in ("circle", Theme.secondary) }
    /// Makes each row a button.
    var open: ((Row) -> Void)?

    var body: some View {
        if rows.isEmpty {
            Text(empty).quiet().cardRow()
        } else {
            let top = max(rows.map(\.value).max() ?? 1, 1)
            VStack(spacing: 0) {
                ForEach(rows) { row in
                    if let open {
                        Button { open(row) } label: { line(row, top) }.buttonStyle(RowStyle())
                            .accessibilityHint("Opens the page").accessibilityIdentifier("page")
                    } else { line(row, top) }
                }
            }
        }
    }

    private func line(_ row: Row, _ top: Int) -> some View {
        let mark = icon(row)
        return HStack(spacing: 10) {
            Tile(icon: mark.name, color: mark.color)
            Text(row.label).lineLimit(1).truncationMode(.middle)
            Spacer(minLength: 8)
            Capsule().fill(Theme.raised).frame(width: 72, height: 4)
                .overlay(alignment: .leading) { Capsule().fill(Theme.people).frame(width: max(4, 72 * CGFloat(row.value) / CGFloat(top)), height: 4) }
                .accessibilityHidden(true)
            Text(Format.count(row.value)).monospacedDigit().lineLimit(1).frame(minWidth: 46, alignment: .trailing)
        }
        .font(.subheadline.weight(.medium))
        .foregroundStyle(Theme.ink)
        .cardRow()
        .accessibilityElement(children: .combine)
    }

    /// Where someone came from, as a picture.
    static func source(_ row: Row) -> (name: String, color: Color) {
        let s = row.id.lowercased()
        if ["google", "bing", "duckduckgo", "yahoo", "ecosia", "brave"].contains(where: s.contains) { return ("magnifyingglass", Theme.people) }
        if s.contains("direct") { return ("arrow.up.right", Theme.secondary) }
        if s.contains("mail") || s.contains("newsletter") { return ("envelope.fill", Theme.warning) }
        if ["x.com", "t.co", "twitter", "facebook", "instagram", "reddit", "linkedin", "tiktok", "youtube", "threads"].contains(where: s.contains) { return ("bubble.left.fill", Theme.secondary) }
        return ("link", Theme.secondary)
    }
}
