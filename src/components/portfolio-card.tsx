import {
  Activity,
  AlertTriangle,
  Flame,
  Minus,
  MoreVertical,
  PlugZap,
  TrendingUp,
  Trophy,
} from "lucide-react";

import { Delta } from "@/components/data-bits";
import { Checkbox } from "@/components/ui/checkbox";
import { deltaPct } from "@/lib/metrics";
import { formatMetric, metricDef, metricValue, type MetricId } from "@/lib/portfolio-metrics";
import type { PortfolioPoint } from "@/lib/portfolio.server";
import { siteMetricValue, surgeRatio, type SiteState, type SiteStats } from "@/lib/site-state";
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
  collecting: { label: "Collecting data", hint: "No visits reported yet" },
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
        <Flame className="size-3" aria-hidden /> Going viral
      </span>
    );
  }
  if (state.state === "surging") {
    return (
      <span className={cn(common, "bg-surge-soft text-surge")}>
        <TrendingUp className="size-3" aria-hidden /> Surging
      </span>
    );
  }
  if (state.state === "top") {
    return (
      <span className={cn(common, "bg-positive-soft text-positive")}>
        <Trophy className="size-3" aria-hidden /> Top performer
      </span>
    );
  }
  if (state.state === "inactive") {
    return (
      <span className={cn(common, "bg-muted text-muted-foreground")}>
        <Minus className="size-3" aria-hidden /> No visitors in 30 days
      </span>
    );
  }
  return null;
}

export function RankBadge({ state, metric }: { state: SiteState; metric: MetricId }) {
  if (state.rank === 0 || state.total < 2) return null;
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-hairline px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
      #{state.rank} of {state.total} by {metricDef(metric).short}
    </span>
  );
}

export function Sparkline({
  points,
  metric,
  color,
  dimmed,
}: {
  points: readonly PortfolioPoint[];
  metric: MetricId;
  color: string;
  dimmed?: boolean;
}) {
  const values = points.map((p) => metricValue(p, metric));
  const max = Math.max(...values, 1);
  const width = 100;
  const height = 32;
  const step = values.length > 1 ? width / (values.length - 1) : width;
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
      className={cn("h-8 w-full", dimmed && "opacity-50 saturate-0")}
      role="img"
      aria-label={`30-day ${metricDef(metric).short} trend`}
    >
      <path d={area} fill={color} fillOpacity={0.12} />
      <path
        d={path}
        fill="none"
        stroke={color}
        strokeWidth={1.5}
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

export function PortfolioCardSkeleton() {
  return (
    <div className="h-[168px] animate-pulse rounded-2xl border border-hairline bg-surface p-4">
      <div className="h-3 w-32 rounded bg-muted" />
      <div className="mt-3 h-6 w-24 rounded bg-muted" />
      <div className="mt-3 h-8 w-full rounded bg-muted" />
    </div>
  );
}

export function PortfolioCard({
  site,
  stats,
  state,
  series,
  metric,
  current,
  selectable,
  selected,
  onOpen,
  onToggleSelect,
  onMenu,
  cardRef,
}: {
  site: { id: string; name: string; domain: string | null; currency: string };
  stats: SiteStats;
  state: SiteState;
  series: readonly PortfolioPoint[];
  metric: MetricId;
  current: { label: string; formatted: string; live: boolean };
  selectable: boolean;
  selected: boolean;
  onOpen: () => void;
  onToggleSelect: () => void;
  onMenu: () => void;
  /** Ref callback used by the Portfolio to track on-screen cards. */
  cardRef?: (el: HTMLElement | null) => void;
}) {
  const accent = ACCENT[state.state];
  const dimmed = state.state === "inactive" || state.state === "tracker_issue";
  const def = metricDef(metric);
  const total = siteMetricValue(stats, metric);
  const prev = metricValue(stats.previous, metric);
  const change = deltaPct(total, prev);
  const emphasised = state.state === "top";
  const hot = state.state === "viral" || state.state === "surging";

  const newActivity = prev <= 0 && total > 0;

  return (
    <div
      ref={cardRef}
      data-site-id={site.id}
      className={cn(
        "relative rounded-2xl border border-hairline bg-surface p-4",
        dimmed && "bg-surface/70",
        selected && "ring-2 ring-primary",
      )}
    >
      <span className="sr-only" role="status">
        {state.statusText}
      </span>

      <div className="flex items-start gap-2">
        {selectable ? (
          <Checkbox
            checked={selected}
            onCheckedChange={onToggleSelect}
            className="mt-1"
            aria-label={`Select ${site.domain ?? site.name}`}
          />
        ) : null}
        <button
          className="min-w-0 flex-1 text-left"
          onClick={selectable ? onToggleSelect : onOpen}
          aria-label={`Open analytics for ${site.domain ?? site.name}`}
        >
          <p className="truncate text-sm font-semibold">{site.domain ?? site.name}</p>
          {site.domain ? (
            <p className="truncate text-[11px] text-muted-foreground">{site.name}</p>
          ) : null}
        </button>
        <button
          onClick={(e) => {
            e.stopPropagation();
            onMenu();
          }}
          className="-mr-1 -mt-1 flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground"
          aria-label={`Actions for ${site.name}`}
        >
          <MoreVertical className="size-4" />
        </button>
      </div>

      <div className="mt-2 flex items-end justify-between gap-3">
        <div className="min-w-0">
          <p
            className={cn(
              "inline-flex items-center gap-1.5 text-[17px] font-semibold leading-6 tabular-nums",
              dimmed && "text-muted-foreground",
            )}
            style={hot ? { color: accent } : undefined}
          >
            {current.live ? (
              <span
                className={cn("size-2 rounded-full", hot && "motion-safe:animate-pulse")}
                style={{ backgroundColor: hot ? accent : "var(--color-positive)" }}
                aria-hidden
              />
            ) : (
              <Activity className="size-3.5 text-muted-foreground" aria-hidden />
            )}
            {current.formatted}
            <span className="text-[11px] font-medium text-muted-foreground">{current.label}</span>
          </p>
          <p
            className={cn(
              "mt-1 text-[20px] font-semibold leading-7 tabular-nums",
              dimmed && "text-muted-foreground",
            )}
            style={emphasised ? { color: "var(--color-positive)" } : undefined}
          >
            {formatMetric(total, metric, site.currency)}{" "}
            <span className="text-[11px] font-medium text-muted-foreground">
              {def.short} · last 30 days
            </span>
          </p>
          <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-muted-foreground">
            {newActivity ? (
              <span className="font-semibold text-positive">New activity</span>
            ) : (
              <Delta value={change} />
            )}
            <span>vs previous 30 days</span>
          </div>
        </div>
      </div>

      <div className="mt-2">
        <Sparkline points={series} metric={metric} color={accent} dimmed={dimmed} />
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        <StateBadge state={state} />
        <RankBadge state={state} metric={metric} />
        {hot ? (
          <span className="text-[11px] tabular-nums text-muted-foreground">
            {surgeRatio(stats).toFixed(1)}× the usual for this weekday &amp; hour
          </span>
        ) : null}
      </div>
    </div>
  );
}
