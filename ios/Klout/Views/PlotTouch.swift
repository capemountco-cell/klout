import SwiftUI
import UIKit

/// Tap to pick, or hold and slide. UIKit's recognisers share the finger with the
/// page, so a swipe that starts here still scrolls; SwiftUI's own
/// gesture held on to it and the page got stuck.
struct PlotTouch: UIViewRepresentable {
    /// Where the finger is, from 0 at the left edge to 1 at the right, and whether it is sliding.
    let touch: (CGFloat, Bool) -> Void

    func makeCoordinator() -> Coordinator { Coordinator(touch) }

    func makeUIView(context: Context) -> UIView {
        let view = UIView()
        view.isAccessibilityElement = false
        view.addGestureRecognizer(UITapGestureRecognizer(target: context.coordinator, action: #selector(Coordinator.tapped)))
        let hold = UILongPressGestureRecognizer(target: context.coordinator, action: #selector(Coordinator.held))
        hold.minimumPressDuration = 0.18
        view.addGestureRecognizer(hold)
        return view
    }

    func updateUIView(_ view: UIView, context: Context) { context.coordinator.touch = touch }

    @MainActor final class Coordinator: NSObject {
        var touch: (CGFloat, Bool) -> Void
        init(_ touch: @escaping (CGFloat, Bool) -> Void) { self.touch = touch }

        private func place(_ g: UIGestureRecognizer) -> CGFloat { g.location(in: g.view).x / max(g.view?.bounds.width ?? 1, 1) }

        @objc func tapped(_ g: UITapGestureRecognizer) { touch(place(g), false) }
        @objc func held(_ g: UILongPressGestureRecognizer) {
            if g.state == .began || g.state == .changed { touch(place(g), true) }
        }
    }
}
