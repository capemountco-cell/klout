/**
 * Centralized branding. Everything user-visible about the product identity
 * lives here so the temporary "Revenue" wordmark can be swapped later
 * without touching feature code.
 */
export const brand = {
  /** Product wordmark. */
  name: "Klout",
  /** Single-character mark used in avatars / dock. */
  mark: "K",
  tagline: "Google Analytics, made readable",
  description:
    "Connect Google Analytics and see what produced revenue, where it's leaking and what to do next — on your phone.",
  /** Query param + storage prefix, keeps URLs brand-neutral if renamed. */
  storagePrefix: "rv",
  /** Tracker script filename served from /public. */
  trackerFile: "/rv.js",
  supportEmail: "",
} as const;

export function pageTitle(section: string): string {
  return `${section} · ${brand.name}`;
}
