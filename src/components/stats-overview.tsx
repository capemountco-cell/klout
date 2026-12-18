import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ChevronDown } from "lucide-react";
import { useState } from "react";
import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis } from "recharts";

import { Card, Delta, Loading, MetricTile, SectionTitle } from "@/components/data-bits";
import { DataNotices } from "@/components/google-connect";
import { GA_DIMENSION_LABELS, GA_UNSUPPORTED_DIMENSIONS } from "@/lib/data-source";
import { deltaPct, formatCount, formatDuration, formatPct } from "@/lib/metrics";
import { useScope } from "@/lib/scope";
import type { BreakdownRow, CompareMode, Granularity } from "@/lib/stats.server";
import { getStats } from "@/lib/stats.functions";
import { cn } from "@/lib/utils";

const GRANULARITIES: { id: Granularity; label: string }[] = [
  { id: "hour", label: "Hour" },
  { id: "day", label: "Day" },
  { id: "month", label: "Month" },
];

const COMPARES: { id: CompareMode; label: string }[] = [
  { id: "previous", label: "Previous period" },
  { id: "yoy", label: "Year over year" },
  { id: "none", label: "No comparison" },
];

const BREAKDOWNS = [
  { id: "page", label: "Pages" },
  { id: "entry", label: "Entry pages" },
  { id: "exit", label: "Exit pages" },
  { id: "referrer", label: "Referrers" },
  { id: "channel", label: "Channels" },
  { id: "utm_source", label: "UTM sources" },
  { id: "utm_medium", label: "UTM mediums" },
  { id: "utm_campaign", label: "Campaigns" },
  { id: "country", label: "Countries" },
  { id: "device", label: "Devices" },
  { id: "browser", label: "Browsers" },
  { id: "os", label: "Operating systems" },
  { id: "viewport", label: "Viewports" },
  { id: "visitor_type", label: "New vs returning" },
  { id: "goal_event", label: "Goal events" },
] as const;

export function StatsOverview() {
  const scope = useScope();
  const fetchStats = useServerFn(getStats);

  const [granularity, setGranularity] = useState<Granularity>(
    scope.range === "24h" ? "hour" : "day",
  );
  const [compare, setCompare] = useState<CompareMode>("previous");
  const [excludeBounces, setExcludeBounces] = useState(false);

  const { data, isPending } = useQuery({
    queryKey: [
      "stats",
      scope.siteIds.join(","),
      scope.range,
      scope.periodOffset,
      granularity,
      compare,
      excludeBounces,
    ],
    queryFn: () =>
      fetchStats({
        data: {
          siteIds: scope.siteIds,
          from: scope.from,
          to: scope.to,
          granularity,
          compare,
          excludeBounces,
        },
      }),
    enabled: scope.siteIds.length > 0,
    staleTime: 30_000,
    placeholderData: (prev) => prev,
  });

  if (isPending || !data) return <Loading rows={5} />;

  const t = data.totals;
  const prev = data.comparison;
  const d = (pick: (x: typeof t) => number) => (prev ? deltaPct(pick(t), pick(prev)) : null);
  const hasData = t.pageviews > 0 || t.sessions > 0;
  // GA4 has no exit pages, JS errors, Web Vitals, unique devices or median
  // visit length, and can't drop bounced sessions from a report. Those are
  // hidden for GA sites rather than shown as a misleading zero.
  const isGa = data.source === "ga4";
  const breakdowns = BREAKDOWNS.filter((b) => !isGa || !GA_UNSUPPORTED_DIMENSIONS.has(b.id)).map(
    (b) => ({ ...b, label: (isGa && GA_DIMENSION_LABELS[b.id]) || b.label }),
  );
  const needsConnect = data.notices.some((n) => n.kind === "connect");

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Segmented
          options={GRANULARITIES.map((g) => ({ id: g.id, label: g.label }))}
          value={granularity}
          onChange={(v) => setGranularity(v as Granularity)}
        />
        <Segmented
          options={COMPARES.map((c) => ({ id: c.id, label: c.label }))}
          value={compare}
          onChange={(v) => setCompare(v as CompareMode)}
        />
        {isGa ? null : (
          <button
            onClick={() => setExcludeBounces((v) => !v)}
            className={cn(
              "min-h-9 rounded-full border px-3 py-1.5 text-xs font-medium",
              excludeBounces
                ? "border-primary bg-primary text-primary-foreground"
                : "border-hairline text-muted-foreground",
            )}
          >
            Exclude bounces
          </button>
        )}
      </div>

      <DataNotices notices={data.notices} className="mb-3" />

      <p className="mb-3 text-[11px] text-muted-foreground">
        {scope.periodLabel} · updated {new Date(data.freshAt).toLocaleTimeString()}
        {isGa
          ? " · Google Analytics, whole days in the property's time zone"
          : t.lastEventAt
            ? ` · last event ${new Date(t.lastEventAt).toLocaleString()}`
            : ""}
      </p>

      {!hasData && !needsConnect ? (
        <Card className="mb-3">
          <p className="text-sm text-muted-foreground">
            {isGa
              ? "Google Analytics reported no visits for this site in this period. Today's numbers can take a few hours to appear in GA."
              : "Collecting data — no visits recorded for this site in this period yet. Install or verify the tracker in the setup guide."}
          </p>
        </Card>
      ) : null}

      <div className="grid grid-cols-2 gap-3">
        <MetricTile
          label="Visitors"
          value={formatCount(t.visitors)}
          delta={d((x) => x.visitors)}
          emphasis
        />
        <MetricTile label="Visits" value={formatCount(t.sessions)} delta={d((x) => x.sessions)} />
        <MetricTile
          label="Pageviews"
          value={formatCount(t.pageviews)}
          delta={d((x) => x.pageviews)}
        />
        <MetricTile
          label={isGa ? "Active users" : "Active sessions"}
          value={formatCount(t.activeSessions)}
          hint={isGa ? "last 30 minutes" : "right now"}
        />
        <MetricTile
          label="Bounce rate"
          value={formatPct(t.sessions > 0 ? t.bouncedSessions / t.sessions : 0)}
          delta={d((x) => (x.sessions > 0 ? x.bouncedSessions / x.sessions : 0))}
        />
        <MetricTile
          label="Avg visit"
          value={formatDuration(Math.round(t.avgDurationSeconds))}
          delta={d((x) => x.avgDurationSeconds)}
        />
        {isGa ? null : (
          <MetricTile
            label="Median visit"
            value={formatDuration(Math.round(t.medianDurationSeconds))}
          />
        )}
        <MetricTile
          label="Pages / visit"
          value={t.pagesPerVisit.toFixed(2)}
          delta={d((x) => x.pagesPerVisit)}
        />
        <MetricTile
          label="New vs returning"
          value={`${formatCount(t.newVisitors)} / ${formatCount(t.returningVisitors)}`}
        />
        {isGa ? null : <MetricTile label="Unique devices" value={formatCount(t.uniqueDevices)} />}
        <MetricTile
          label={isGa ? "Key events" : "Goal completions"}
          value={formatCount(t.goalCompletions)}
          delta={d((x) => x.goalCompletions)}
        />
        {isGa ? null : <MetricTile label="JS errors" value={formatCount(t.jsErrors)} />}
      </div>

      <SectionTitle hint={`${granularity}ly`}>Traffic over time</SectionTitle>
      <Card className="px-2 pb-2 pt-4">
        <div className="h-40 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={data.series} margin={{ left: 8, right: 8, top: 4, bottom: 0 }}>
              <defs>
                <linearGradient id="statsVisitors" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--color-primary)" stopOpacity={0.3} />
                  <stop offset="100%" stopColor="var(--color-primary)" stopOpacity={0} />
                </linearGradient>
              </defs>
              <XAxis
                dataKey="bucket"
                tickFormatter={(v: string) =>
                  granularity === "hour"
                    ? new Date(v).toLocaleTimeString(undefined, { hour: "2-digit" })
                    : new Date(v).toLocaleDateString(undefined, { month: "short", day: "numeric" })
                }
                tickLine={false}
                axisLine={false}
                minTickGap={26}
                tick={{ fontSize: 10, fill: "var(--color-muted-foreground)" }}
              />
              <Tooltip
                contentStyle={{
                  borderRadius: 12,
                  border: "1px solid var(--color-hairline)",
                  fontSize: 12,
                }}
                labelFormatter={(v: string) => new Date(v).toLocaleString()}
              />
              <Area
                type="monotone"
                dataKey="visitors"
                stroke="var(--color-primary)"
                strokeWidth={2}
                fill="url(#statsVisitors)"
              />
              <Area
                type="monotone"
                dataKey="pageviews"
                stroke="var(--color-positive)"
                strokeWidth={1.5}
                fillOpacity={0}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </Card>

      {breakdowns.map((b) => (
        <RankedCards key={b.id} title={b.label} rows={data.breakdowns[b.id] ?? []} />
      ))}

      {isGa ? null : (
        <>
          <SectionTitle hint="from tracker telemetry">Site health</SectionTitle>
          <Card className="space-y-2">
            <div className="flex items-center justify-between text-sm">
              <span className="text-muted-foreground">JavaScript errors</span>
              <span className="font-medium tabular-nums">{formatCount(t.jsErrors)}</span>
            </div>
            {Object.keys(t.vitals).length === 0 ? (
              <p className="text-xs text-muted-foreground">
                Collecting Web Vitals — measurements appear once visitors load pages with the latest
                tracker.
              </p>
            ) : (
              Object.entries(t.vitals).map(([name, value]) => (
                <div key={name} className="flex items-center justify-between text-sm">
                  <span className="text-muted-foreground">{name}</span>
                  <span className="font-medium tabular-nums">
                    {name === "CLS" ? Number(value).toFixed(3) : `${Math.round(Number(value))} ms`}
                  </span>
                </div>
              ))
            )}
          </Card>

          <RankedCards title="Recent errors" rows={data.breakdowns.error ?? []} />
        </>
      )}
    </>
  );
}

function Segmented({
  options,
  value,
  onChange,
}: {
  options: { id: string; label: string }[];
  value: string;
  onChange: (id: string) => void;
}) {
  return (
    <div className="flex shrink-0 items-center rounded-full border border-hairline bg-surface p-0.5">
      {options.map((o) => (
        <button
          key={o.id}
          onClick={() => onChange(o.id)}
          className={cn(
            "min-h-9 rounded-full px-2.5 py-1 text-xs font-medium transition-colors",
            value === o.id ? "bg-primary text-primary-foreground" : "text-muted-foreground",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Mobile-first ranked list: cards with an inline proportional grayscale bar. */
function RankedCards({ title, rows }: { title: string; rows: BreakdownRow[] }) {
  const [expanded, setExpanded] = useState(false);
  const visible = expanded ? rows : rows.slice(0, 5);
  const max = Math.max(...rows.map((r) => r.pageviews || r.sessions), 1);

  return (
    <>
      <SectionTitle>{title}</SectionTitle>
      <div className="overflow-hidden rounded-2xl border border-hairline bg-surface">
        {rows.length === 0 ? (
          <p className="px-4 py-6 text-center text-sm text-muted-foreground">
            Collecting data for this period.
          </p>
        ) : (
          visible.map((row, i) => <RankedRow key={row.key} row={row} index={i} max={max} />)
        )}
        {rows.length > 5 ? (
          <button
            onClick={() => setExpanded((v) => !v)}
            className="flex min-h-11 w-full items-center justify-center gap-1 border-t border-hairline text-xs font-medium text-muted-foreground"
          >
            {expanded ? "Show less" : `Show all ${rows.length}`}
            <ChevronDown
              className={cn("size-3.5 transition-transform", expanded && "rotate-180")}
            />
          </button>
        ) : null}
      </div>
    </>
  );
}

function RankedRow({ row, index, max }: { row: BreakdownRow; index: number; max: number }) {
  const value = row.pageviews || row.sessions;
  const widthPct = (value / max) * 100;
  const variant = value > 3 ? "active" : value >= 1 ? "medium" : "inactive";

  const label = row.key;
  const supporting = `${formatCount(row.visitors)} visitors${
    row.bounceRate > 0 ? ` · ${formatPct(row.bounceRate, 0)} bounce` : ""
  }${row.avgDuration > 0 ? ` · ${formatDuration(Math.round(row.avgDuration))}` : ""}`;
  const primaryValue = formatCount(value);

  return (
    <div
      className={cn(
        "relative px-4 py-3",
        index > 0 && "border-t border-hairline",
        variant === "inactive" && "bg-breakdown-inactive",
      )}
    >
      <div
        className={cn(
          "absolute inset-y-0 left-0",
          variant === "active" && "bg-breakdown-active",
          variant === "medium" && "bg-breakdown-medium",
        )}
        style={{ width: `${widthPct}%` }}
        aria-hidden
      />

      {/* Base text layer: dark text on white/gray backgrounds. */}
      <div className="relative flex items-center justify-between gap-3 text-breakdown-medium-foreground">
        <div className="min-w-0">
          <p className="truncate text-sm font-medium">{label}</p>
          <p className="text-[11px] tabular-nums text-muted-foreground">{supporting}</p>
        </div>
        <p className="shrink-0 text-sm font-semibold tabular-nums">{primaryValue}</p>
      </div>

      {/* Inverted text layer clipped to the active bar so labels stay legible. */}
      {variant === "active" && widthPct > 0 && (
        <div
          className="pointer-events-none absolute inset-y-0 left-0 z-10 overflow-hidden text-breakdown-active-foreground"
          style={{ width: `${widthPct}%` }}
          aria-hidden
        >
          <div
            className="flex items-center justify-between gap-3 px-4 py-3"
            style={{ width: `${(100 / widthPct) * 100}%` }}
          >
            <div className="min-w-0">
              <p className="truncate text-sm font-medium">{label}</p>
              <p className="text-[11px] tabular-nums text-breakdown-active-foreground/70">
                {supporting}
              </p>
            </div>
            <p className="shrink-0 text-sm font-semibold tabular-nums">{primaryValue}</p>
          </div>
        </div>
      )}
    </div>
  );
}

export { Delta };
