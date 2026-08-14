import { Activity, AlertTriangle, Flame, Minus, PlugZap, TrendingUp, Trophy } from "lucide-react";

import { formatCount, formatMoney } from "@/lib/metrics";
import type { PortfolioPoint } from "@/lib/portfolio.server";
import {
  metricValue,
  surgeRatio,
  type PortfolioMetric,
  type SiteState,
  type SiteStats,
} from "@/lib/site-state";
import { cn } from "@/lib/utils";

/** One accent colour per state. Only the headline stat + chart use it. */
const ACCENT: Record<SiteState["state"], string> = {
  viral: "var(--color-viral)",
  surging: "var(--color-surge)",
  top: "var(--color-positive)",
  inactive: "var(--color-muted-foreground)",
  tracker_issue: "var(--color-muted-foreground)",
  normal: "var(--color-chart-2)",
};

const HEALTH_COPY: Record<string, { label: string; hint: string }> = {
  not_installed: { label: "Not installed", hint: "Add the tracker snippet to start collecting" },
  collecting: { label: "Collecting data", hint: "Waiting for the first event" },
  disconnected: { label: "Tracker disconnected", hint: "No events received in 30 days" },
};

export function StateBadge({ state }: { state: SiteState }) {
  const common =
    "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold";

  if (state.state === "tracker_issue") {
    const copy = HEALTH_COPY[state.health] ?? HEALTH_COPY["collecting"]!;
    const Icon = state.health === "disconnected" ? PlugZap : AlertTriangle;
    return (
      <span className={cn(common, "bg-muted text-muted-foreground")} title={copy.hint}>
        <Icon className="size-3" aria-hidden />
        {copy.label}
      </span>
    );
  }

  if (state.state === "viral") {
    return (
      <span className={cn(common, "bg-viral-soft text-viral")}>
        <Flame className="size-3" aria-hidden />
        Going viral
      </span>
    );
  }

  if (state.state === "surging") {
    return (
      <span className={cn(common, "bg-surge-soft text-surge")}>
        <TrendingUp className="size-3" aria-hidden />
        Surging
      </span>
    );
  }

  if (state.state === "top") {
    return (
      <span className={cn(common, "bg-positive-soft text-positive")}>
        <Trophy className="size-3" aria-hidden />
        Top performer
      </span>
    );
  }

  if (state.state === "inactive") {
    return (
      <span className={cn(common, "bg-muted text-muted-foreground")}>
        <Minus className="size-3" aria-hidden />
        No visitors in 30 days
      </span>
    );
  }

  return null;
}

/** A viral or surging site still shows its portfolio rank. */
export function RankBadge({ state, metric }: { state: SiteState; metric: PortfolioMetric }) {
  if (state.rank === 0 || state.total < 2) return null;
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-hairline px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
      #{state.rank} of {state.total} by {metric}
    </span>
  );
}

export function Sparkline({
  points,
  metric,
  color,
  dimmed,
}: {
  points: PortfolioPoint[];
  metric: PortfolioMetric;
  color: string;
  dimmed?: boolean;
}) {
  const values = points.map((p) =>
    metric === "revenue" ? p.revenueMinor : metric === "pageviews" ? p.pageviews : p.visitors,
  );
  const max = Math.max(...values, 1);
  const width = 100;
  const height = 28;
  const step = values.length > 1 ? width / (values.length - 1) : width;
  /** No history yet: draw a flat baseline instead of an invalid empty path. */
  const path =
    values.length === 0
      ? `M0,${height} L${width},${height}`
      : values
          .map(
            (v, i) =>
              `${i === 0 ? "M" : "L"}${(i * step).toFixed(2)},${(height - (v / max) * height).toFixed(2)}`,
          )
          .join(" ");
  const area = `${path} L${width},${height} L0,${height} Z`;

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      className={cn("h-7 w-full", dimmed && "opacity-50 saturate-0")}
      role="img"
      aria-label={`30-day ${metric} trend`}
    >
      <path d={area} fill={color} fillOpacity={0.12} />
      <path d={path} fill="none" stroke={color} strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

export function SitePerformance({
  state,
  stats,
  series,
  metric,
  currency,
}: {
  state: SiteState;
  stats: SiteStats;
  series: PortfolioPoint[];
  metric: PortfolioMetric;
  currency: string;
}) {
  const accent = ACCENT[state.state];
  const dimmed = state.state === "inactive" || state.state === "tracker_issue";
  const value = metricValue(stats, metric);
  const headline =
    metric === "revenue"
      ? formatMoney(value, currency, { compact: true })
      : formatCount(value);
  const emphasised = state.state === "top";
  const live = state.state === "viral" || state.state === "surging";

  return (
    <div className={cn("space-y-2", dimmed && "opacity-75")}>
      <span className="sr-only" role="status">
        {state.statusText}
      </span>

      <div className="flex items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[10px] font-medium uppercase tracking-[0.1em] text-muted-foreground">
            30-day {metric}
          </p>
          <p
            className={cn(
              "text-[20px] font-semibold leading-7 tabular-nums",
              dimmed && "text-muted-foreground",
            )}
            style={emphasised ? { color: "var(--color-positive)" } : undefined}
          >
            {headline}
          </p>
        </div>

        <div className="text-right">
          <p className="text-[10px] font-medium uppercase tracking-[0.1em] text-muted-foreground">
            Live now
          </p>
          <p
            className={cn(
              "inline-flex items-center gap-1.5 text-sm font-semibold tabular-nums",
              dimmed && "text-muted-foreground",
            )}
            style={live ? { color: accent } : undefined}
          >
            {live ? (
              <span
                className="size-2 rounded-full motion-safe:animate-pulse"
                style={{ backgroundColor: accent }}
                aria-hidden
              />
            ) : (
              <Activity className="size-3.5 text-muted-foreground" aria-hidden />
            )}
            {stats.liveVisitors}
          </p>
        </div>
      </div>

      <Sparkline points={series} metric={metric} color={accent} dimmed={dimmed} />

      <div className="flex flex-wrap items-center gap-1.5">
        <StateBadge state={state} />
        <RankBadge state={state} metric={metric} />
        {live ? (
          <span className="text-[11px] text-muted-foreground tabular-nums">
            {surgeRatio(stats).toFixed(1)}× the usual for this weekday &amp; hour
          </span>
        ) : null}
      </div>
    </div>
  );
}
