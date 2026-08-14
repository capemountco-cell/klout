/**
 * Canonical portfolio metric definitions.
 *
 * Additive metrics (visitors are summed per site, revenue, views, goals…) may
 * be summed. Ratios (conversion, bounce, RPV) and averages (duration) are
 * always recomputed from their numerator and denominator — never averaged.
 */
import { formatCount, formatDuration, formatMoney, formatPct } from "./metrics";
import type { PortfolioPoint, PortfolioSite } from "./portfolio.server";

export type MetricId =
  | "visitors"
  | "sessions"
  | "pageviews"
  | "revenue"
  | "rpv"
  | "payers"
  | "purchases"
  | "conversion"
  | "goals"
  | "bounce"
  | "duration";

export type MetricKind = "count" | "money" | "ratio" | "duration";

export type MetricDef = {
  id: MetricId;
  label: string;
  short: string;
  kind: MetricKind;
  /** Revenue-derived metrics carry the attribution + currency caveats. */
  revenue?: boolean;
};

export const PORTFOLIO_METRICS: MetricDef[] = [
  { id: "visitors", label: "Visitors", short: "visitors", kind: "count" },
  { id: "sessions", label: "Visits", short: "visits", kind: "count" },
  { id: "pageviews", label: "Pageviews", short: "pageviews", kind: "count" },
  { id: "revenue", label: "Revenue", short: "revenue", kind: "money", revenue: true },
  { id: "rpv", label: "Revenue / visitor", short: "RPV", kind: "money", revenue: true },
  { id: "payers", label: "Paying customers", short: "customers", kind: "count", revenue: true },
  { id: "purchases", label: "Purchases", short: "purchases", kind: "count", revenue: true },
  { id: "conversion", label: "Conversion rate", short: "conversion", kind: "ratio", revenue: true },
  { id: "goals", label: "Goal completions", short: "goals", kind: "count" },
  { id: "bounce", label: "Bounce rate", short: "bounce rate", kind: "ratio" },
  { id: "duration", label: "Avg visit duration", short: "avg duration", kind: "duration" },
];

export function metricDef(id: MetricId): MetricDef {
  return PORTFOLIO_METRICS.find((m) => m.id === id) ?? PORTFOLIO_METRICS[0]!;
}

export type Totals = {
  visitors: number;
  sessions: number;
  pageviews: number;
  bounced: number;
  durationSeconds: number;
  revenueMinor: number;
  purchases: number;
  payers: number;
  goals: number;
};

export function emptyTotals(): Totals {
  return {
    visitors: 0,
    sessions: 0,
    pageviews: 0,
    bounced: 0,
    durationSeconds: 0,
    revenueMinor: 0,
    purchases: 0,
    payers: 0,
    goals: 0,
  };
}

export function sumPoints(points: readonly PortfolioPoint[]): Totals {
  const t = emptyTotals();
  for (const p of points) {
    t.visitors += p.visitors;
    t.sessions += p.sessions;
    t.pageviews += p.pageviews;
    t.bounced += p.bounced;
    t.durationSeconds += p.durationSeconds;
    t.revenueMinor += p.revenueMinor;
    t.purchases += p.purchases;
    t.payers += p.payers;
    t.goals += p.goals;
  }
  return t;
}

export function addTotals(a: Totals, b: Totals): Totals {
  return {
    visitors: a.visitors + b.visitors,
    sessions: a.sessions + b.sessions,
    pageviews: a.pageviews + b.pageviews,
    bounced: a.bounced + b.bounced,
    durationSeconds: a.durationSeconds + b.durationSeconds,
    revenueMinor: a.revenueMinor + b.revenueMinor,
    purchases: a.purchases + b.purchases,
    payers: a.payers + b.payers,
    goals: a.goals + b.goals,
  };
}

export function addPoints(a: PortfolioPoint, b: PortfolioPoint): PortfolioPoint {
  return { day: a.day, ...addTotals(a, b) } as PortfolioPoint;
}

/** Ratios are recomputed from the weighted numerator/denominator. */
export function metricValue(t: Totals, metric: MetricId): number {
  switch (metric) {
    case "visitors":
      return t.visitors;
    case "sessions":
      return t.sessions;
    case "pageviews":
      return t.pageviews;
    case "revenue":
      return t.revenueMinor;
    case "rpv":
      return t.visitors > 0 ? t.revenueMinor / t.visitors : 0;
    case "payers":
      return t.payers;
    case "purchases":
      return t.purchases;
    case "conversion":
      return t.visitors > 0 ? t.payers / t.visitors : 0;
    case "goals":
      return t.goals;
    case "bounce":
      return t.sessions > 0 ? t.bounced / t.sessions : 0;
    case "duration":
      return t.sessions > 0 ? t.durationSeconds / t.sessions : 0;
  }
}

export function formatMetric(value: number, metric: MetricId, currency: string): string {
  const def = metricDef(metric);
  if (def.kind === "money") return formatMoney(value, currency, { compact: true });
  if (def.kind === "ratio") return formatPct(value);
  if (def.kind === "duration") return formatDuration(value);
  return formatCount(value);
}

/** A lower bounce rate is better; everything else is higher-is-better. */
export function isLowerBetter(metric: MetricId): boolean {
  return metric === "bounce";
}

export type CurrentValue = { value: number; label: string; live: boolean; formatted: string };

/**
 * The "right now" number for a card. Labels stay honest: only visitor counts
 * are truly live, pageviews are a 30-minute window, and money metrics are
 * today's running total.
 */
export function currentValue(
  site: Pick<PortfolioSite, "liveVisitors" | "views30min" | "series">,
  metric: MetricId,
  currency: string,
): CurrentValue {
  const today = site.series.at(-1);
  const todayTotals = today ? sumPoints([today]) : emptyTotals();

  if (metric === "visitors" || metric === "sessions") {
    return {
      value: site.liveVisitors,
      label: "Active now",
      live: true,
      formatted: formatCount(site.liveVisitors),
    };
  }
  if (metric === "pageviews") {
    return {
      value: site.views30min,
      label: "Last 30 minutes",
      live: true,
      formatted: formatCount(site.views30min),
    };
  }
  const value = metricValue(todayTotals, metric);
  return { value, label: "Today", live: false, formatted: formatMetric(value, metric, currency) };
}

/** Split a 60-day series into the current and previous 30-day windows. */
export function splitWindows(series: readonly PortfolioPoint[]): {
  current: Totals;
  previous: Totals;
  currentSeries: PortfolioPoint[];
} {
  const currentSeries = series.slice(-30);
  const previousSeries = series.slice(0, Math.max(0, series.length - 30)).slice(-30);
  return {
    current: sumPoints(currentSeries),
    previous: sumPoints(previousSeries),
    currentSeries,
  };
}
