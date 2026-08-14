/** Browser-safe definitions for basic sharing. */

export const SHARE_METRICS = [
  { id: "visitors", label: "Visitors" },
  { id: "live_visitors", label: "Live visitors" },
  { id: "views", label: "Views" },
  { id: "revenue", label: "Revenue" },
  { id: "purchases", label: "Purchases" },
  { id: "conversion_rate", label: "Conversion rate" },
  { id: "rpv", label: "Revenue per visitor" },
  { id: "trend", label: "Performance trend graph" },
] as const;

export type ShareMetric = (typeof SHARE_METRICS)[number]["id"];

export const SHARE_METRIC_IDS = SHARE_METRICS.map((m) => m.id) as ShareMetric[];

export function metricLabel(id: string): string {
  return SHARE_METRICS.find((m) => m.id === id)?.label ?? id;
}

export function sanitizeMetrics(input: readonly string[]): ShareMetric[] {
  const seen = new Set<string>();
  const out: ShareMetric[] = [];
  for (const id of input) {
    if (seen.has(id)) continue;
    if (!SHARE_METRIC_IDS.includes(id as ShareMetric)) continue;
    seen.add(id);
    out.push(id as ShareMetric);
  }
  return out.length ? out : ["visitors"];
}

export const SHARE_RANGES = [
  { id: "24h", label: "Last 24 hours", days: 1 },
  { id: "7d", label: "Last 7 days", days: 7 },
  { id: "30d", label: "Last 30 days", days: 30 },
  { id: "90d", label: "Last 90 days", days: 90 },
] as const;

export type ShareRangeId = (typeof SHARE_RANGES)[number]["id"];

export const SHARE_EXPIRIES = [
  { id: "1h", label: "1 hour", hours: 1 },
  { id: "24h", label: "24 hours", hours: 24 },
  { id: "7d", label: "7 days", hours: 24 * 7 },
  { id: "30d", label: "30 days", hours: 24 * 30 },
  { id: "custom", label: "Custom", hours: null },
  { id: "never", label: "Never expires", hours: null },
] as const;

export type ShareExpiryId = (typeof SHARE_EXPIRIES)[number]["id"];

export function rangeLabel(kind: string, rangeId: string, from?: string | null, to?: string | null) {
  if (kind === "fixed" && from && to) {
    const f = new Date(from).toLocaleDateString();
    const t = new Date(to).toLocaleDateString();
    return `${f} – ${t}`;
  }
  return SHARE_RANGES.find((r) => r.id === rangeId)?.label ?? "Last 30 days";
}
