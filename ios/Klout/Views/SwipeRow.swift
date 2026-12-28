import SwiftUI

/// A keyword's row. Pulled right and let go, it checks the ranking again. Slid left, it uncovers a
/// Delete button: deleting takes a tap.
struct SwipeRow<Content: View>: View {
    let id: UUID
    let name: String
    /// Why it can't be checked now, if it can't.
    let wait: String?
    let check: () -> Void
    let delete: () async throws -> Void
    @ViewBuilder let content: Content
    @Environment(AppModel.self) private var model
    /// Where the finger has the row, while it's held.
    @State private var held: CGFloat?
    @State private var deleting = false
    @State private var error: String?

    private let width: CGFloat = 84
    /// How far right it has to be pulled.
    private let pull: CGFloat = 84
    private var ready: Bool { wait == nil && (held ?? 0) >= pull }
    private var open: Bool { model.swiped == id }

    var body: some View {
        let shift = held ?? (open ? -width : 0)
        content
            .offset(x: shift)
            .allowsHitTesting(shift == 0)
            .accessibilityAction(named: "Check now") { if wait == nil { check() } }
            .accessibilityAction(named: "Delete") { remove() }
            .background { SwipeReader(open: open, moved: move, ended: end, scrolled: close) }
            .overlay {
                // A tap on the rest of an open row closes it.
                if open { Color.clear.contentShape(Rectangle()).onTapGesture(perform: close).accessibilityHidden(true) }
            }
            .overlay(alignment: .trailing) {
                if shift < 0 { button.offset(x: max(width + shift, 0)) }
            }
            .overlay(alignment: .leading) { if shift > 0 { pulled(shift) } }
            .clipped()
            .sensoryFeedback(.impact, trigger: ready) { _, now in now }
            .errorAlert($error)
            #if DEBUG
            .onAppear { if UserDefaults.standard.string(forKey: "pulled") == name { held = pull + 6 } }
            #endif
            .onDisappear { if open { model.swiped = nil } }
    }

    /// What letting go will do, filling the space the row leaves.
    private func pulled(_ shift: CGFloat) -> some View {
        let turn: Double = min(Double(shift / pull), 1) * 180
        return ZStack {
            if let wait {
                Text(wait).foregroundStyle(Theme.secondary)
            } else {
                HStack(spacing: 4) {
                    Image(systemName: "arrow.clockwise").rotationEffect(Angle(degrees: turn))
                    Text("Check")
                }
                .foregroundStyle(ready ? Color(rgb: 0x111214) : Theme.ink)
            }
        }
        .font(.footnote.weight(.semibold)).oneLine().fixedSize()
        .frame(width: max(shift - 8, 0)).frame(maxHeight: .infinity)
        .background(wait != nil ? Theme.control : ready ? Theme.people : Theme.people.opacity(0.3))
        .clipShape(RoundedRectangle(cornerRadius: 9, style: .continuous))
        .padding(.leading, 4).padding(.vertical, 2)
        .animation(.snappy(duration: 0.15), value: ready)
        .accessibilityHidden(true)
    }

    private var button: some View {
        Button(role: .destructive, action: remove) {
            ZStack {
                if deleting { ProgressView().tint(.white) } else { Text("Delete").font(.subheadline.weight(.semibold)).foregroundStyle(.white).oneLine() }
            }
            .frame(width: width - 8).frame(maxHeight: .infinity)
            .background(Color(rgb: 0xC5403A), in: RoundedRectangle(cornerRadius: 9, style: .continuous))
            .padding(.leading, 4).padding(.trailing, 4).padding(.vertical, 2)
            .contentShape(Rectangle())
        }
        .buttonStyle(PressableCard())
        .disabled(deleting)
        .accessibilityLabel("Delete \(name)")
        .accessibilityIdentifier("deleteRow")
    }

    private func move(_ x: CGFloat) {
        let to = (open ? -width : 0) + x
        // Past the button it only gives a little.
        if to < -width { held = -width + (to + width) / 4 }
        else if to <= 0 { held = to }
        // An open row pushed right only closes.
        else { held = open ? 0 : min(to, pull + 6 + max(to - pull - 6, 0) / 4) }
    }

    private func end(_ speed: CGFloat) {
        let opens = (held ?? 0) + speed * 0.12 < -width / 2
        if ready { check() }
        withAnimation(.snappy(duration: 0.25)) {
            held = nil
            if opens { model.swiped = id } else if open { model.swiped = nil }
        }
    }

    private func close() {
        guard open, !deleting else { return }
        withAnimation(.snappy(duration: 0.25)) { model.swiped = nil }
    }

    private func remove() {
        guard !deleting else { return }
        deleting = true
        Task {
            do { try await delete() } catch { self.error = AppModel.text(error) }
            deleting = false
            withAnimation(.snappy) { if open { model.swiped = nil } }
        }
    }
}

/// Listens for sideways swipes on the page the row is in, so up and down still scrolls and a tap still opens.
private struct SwipeReader: UIViewRepresentable {
    let open: Bool
    let moved: (CGFloat) -> Void
    let ended: (CGFloat) -> Void
    let scrolled: () -> Void

    func makeUIView(context: Context) -> Reader { Reader() }
    func updateUIView(_ view: Reader, context: Context) { view.swipe = self }
    static func dismantleUIView(_ view: Reader, coordinator: ()) { view.detach() }

    final class Reader: UIView, UIGestureRecognizerDelegate {
        var swipe: SwipeReader?
        private lazy var pan = UIPanGestureRecognizer(target: self, action: #selector(panned))
        private weak var scroll: UIScrollView?

        override func didMoveToWindow() {
            super.didMoveToWindow()
            detach()
            guard window != nil else { return }
            var up = superview
            while let v = up, !(v is UIScrollView) { up = v.superview }
            guard let found = up as? UIScrollView else { return }
            pan.delegate = self
            pan.maximumNumberOfTouches = 1
            found.addGestureRecognizer(pan)
            found.panGestureRecognizer.addTarget(self, action: #selector(scrolls))
            scroll = found
        }

        func detach() {
            scroll?.removeGestureRecognizer(pan)
            scroll?.panGestureRecognizer.removeTarget(self, action: #selector(scrolls))
            scroll = nil
        }

        @objc private func panned(_ g: UIPanGestureRecognizer) {
            switch g.state {
            case .began, .changed: swipe?.moved(g.translation(in: self).x)
            case .ended: swipe?.ended(g.velocity(in: self).x)
            case .cancelled, .failed: swipe?.ended(0)
            default: break
            }
        }

        @objc private func scrolls(_ g: UIPanGestureRecognizer) { if g.state == .began { swipe?.scrolled() } }

        func gestureRecognizer(_ g: UIGestureRecognizer, shouldReceive touch: UITouch) -> Bool { bounds.contains(touch.location(in: self)) }

        override func gestureRecognizerShouldBegin(_ g: UIGestureRecognizer) -> Bool {
            guard g === pan else { return super.gestureRecognizerShouldBegin(g) }
            let v = pan.velocity(in: self)
            // A swipe that starts at the edge of the screen goes back a page.
            let start = pan.location(in: nil).x - pan.translation(in: nil).x
            return abs(v.x) > abs(v.y) * 1.2 && (v.x < 0 || swipe?.open == true || start > 30)
        }

        // The page waits for the row to turn a swipe down before it scrolls.
        func gestureRecognizer(_ g: UIGestureRecognizer, shouldBeRequiredToFailBy other: UIGestureRecognizer) -> Bool { other === scroll?.panGestureRecognizer }
    }
}
