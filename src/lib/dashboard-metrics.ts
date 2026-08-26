/**
 * The six metrics that head the dashboard.
 *
 * One descriptor drives three things that used to drift apart: the label and
 * value in the strip, the delta beneath it, and the series the chart draws
 * when that metric is selected. Adding a metric means adding it here once.
 *
 * Only revenue, visitors and conversions are actually stored per bucket, so
 * the ratio metrics are derived from those. A bucket with no visitors has no
 * meaningful ratio, so it yields 0 rather than a division by zero.
 */

import { formatCount, formatMoney, formatPct } from "./metrics";

export type MetricId = "revenue" | "visitors" | "conversion" | "rpv" | "aov" | "ltv";

/** The per-bucket shape produced by `timeseries()`. */
export type TrendPoint = {
  bucket: string;
  revenueMinor: number;
  visitors: number;
  conversions: number;
};

/** The fields of `Summary` the strip reads. Structural, so no server import. */
export type MetricSummary = {
  currency: string;
  revenueMinor: number;
  visitors: number;
  purchases: number;
  payingCustomers: number;
  rpvMinor: number;
  conversionRate: number;
  aovMinor: number;
  ltvMinor: number;
};

export type MetricFormat = "money" | "count" | "percent";

export type MetricDescriptor = {
  id: MetricId;
  label: string;
  format: MetricFormat;
  /** Key into the deltas map, when the period-over-period change is computed. */
  deltaKey: "revenue" | "visitors" | "conversion" | "rpv" | "aov" | null;
  value: (s: MetricSummary) => number;
  /** The metric's value for a single chart bucket. */
  series: (p: TrendPoint) => number;
  /** Supporting text under the value, when there is something worth adding. */
  hint?: (s: MetricSummary) => string | null;
};

const ratio = (numerator: number, denominator: number) =>
  denominator > 0 ? numerator / denominator : 0;

export const DASHBOARD_METRICS: readonly MetricDescriptor[] = [
  {
    id: "revenue",
    label: "Revenue",
    format: "money",
    deltaKey: "revenue",
    value: (s) => s.revenueMinor,
    series: (p) => p.revenueMinor,
  },
  {
    id: "visitors",
    label: "Visitors",
    format: "count",
    deltaKey: "visitors",
    value: (s) => s.visitors,
    series: (p) => p.visitors,
  },
  {
    id: "conversion",
    label: "Conversion",
    format: "percent",
    deltaKey: "conversion",
    value: (s) => s.conversionRate,
    series: (p) => ratio(p.conversions, p.visitors),
  },
  {
    id: "rpv",
    label: "Revenue / visitor",
    format: "money",
    deltaKey: "rpv",
    value: (s) => s.rpvMinor,
    series: (p) => ratio(p.revenueMinor, p.visitors),
  },
  {
    id: "aov",
    label: "Order value",
    format: "money",
    deltaKey: "aov",
    value: (s) => s.aovMinor,
    series: (p) => ratio(p.revenueMinor, p.conversions),
  },
  {
    id: "ltv",
    label: "LTV / customer",
    format: "money",
    deltaKey: null,
    value: (s) => s.ltvMinor,
    series: (p) => ratio(p.revenueMinor, p.conversions),
    hint: (s) => (s.payingCustomers > 0 ? `${formatCount(s.payingCustomers)} buyers` : null),
  },
] as const;

export function metricById(id: MetricId): MetricDescriptor {
  const found = DASHBOARD_METRICS.find((m) => m.id === id);
  // The id type is closed over DASHBOARD_METRICS, so this cannot miss.
  if (!found) throw new Error(`Unknown metric: ${id}`);
  return found;
}

/** Renders a metric's value in its own units. */
export function formatMetric(
  value: number,
  format: MetricFormat,
  currency: string,
  opts: { compact?: boolean } = {},
): string {
  switch (format) {
    case "money":
      return formatMoney(value, currency, opts);
    case "percent":
      return formatPct(value, 2);
    default:
      return formatCount(value);
  }
}

/** Which column ranks a breakdown's rows and sets each bar's length. */
export type BreakdownMeasure = "revenue" | "visitors" | "conversion" | "rpv";

export const BREAKDOWN_MEASURES: { id: BreakdownMeasure; label: string }[] = [
  { id: "revenue", label: "Revenue" },
  { id: "visitors", label: "Visitors" },
  { id: "conversion", label: "Conversion" },
  { id: "rpv", label: "RPV" },
];
