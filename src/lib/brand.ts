/**
 * Centralized branding. Everything user-visible about the product identity
 * lives here so the temporary "Revenue" wordmark can be swapped later
 * without touching feature code.
 */
export const brand = {
  /** Temporary working wordmark. Replace when permanent identity exists. */
  name: "Revenue",
  /** Single-character mark used in avatars / dock. */
  mark: "R",
  tagline: "Revenue-first web analytics",
  description:
    "See what produced revenue, where revenue is leaking, and what to do next — on your phone.",
  /** Query param + storage prefix, keeps URLs brand-neutral if renamed. */
  storagePrefix: "rv",
  /** Tracker script filename served from /public. */
  trackerFile: "/rv.js",
  supportEmail: "",
} as const;

export function pageTitle(section: string): string {
  return `${section} · ${brand.name}`;
}
