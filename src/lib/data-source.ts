/**
 * Client-safe description of where a site's numbers come from.
 *
 * "ga4" sites read live from Google Analytics. "tracker" sites (and the demo
 * workspace) read from the first-party event tables. GA doesn't expose every
 * figure the tracker did, so screens use this to hide what isn't available
 * rather than showing a misleading zero.
 */
import type { Dimension } from "./stats.server";

export type DataSource = "tracker" | "ga4" | "mixed";

export type DataNotice = {
  /** "connect": Google isn't connected (or access expired). */
  kind: "connect" | "error" | "info";
  message: string;
};

/** Breakdown cards the GA4 Data API has no equivalent for. */
export const GA_UNSUPPORTED_DIMENSIONS: ReadonlySet<Dimension> = new Set<Dimension>([
  "exit",
  "error",
]);

/** Card titles where GA's dimension differs from the tracker's. */
export const GA_DIMENSION_LABELS: Partial<Record<Dimension, string>> = {
  referrer: "Sources",
  utm_source: "Source / medium",
  utm_medium: "Mediums",
  viewport: "Screen resolutions",
  goal_event: "Events",
};

export function sourceLabel(source: DataSource): string {
  if (source === "ga4") return "Google Analytics";
  if (source === "mixed") return "Google Analytics + tracker";
  return "Tracker";
}

export type GoogleStatus =
  | { state: "connected"; email: string | null; connectedAt: string }
  | { state: "disconnected" }
  | { state: "unavailable"; reason: string };
