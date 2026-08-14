import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ChevronDown } from "lucide-react";
import { useState } from "react";
import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis } from "recharts";

import { Card, Delta, Loading, MetricTile, SectionTitle } from "@/components/data-bits";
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
      </div>

      <p className="mb-3 text-[11px] text-muted-foreground">
        {scope.periodLabel} · updated {new Date(data.freshAt).toLocaleTimeString()}
        {t.lastEventAt ? ` · last event ${new Date(t.lastEventAt).toLocaleString()}` : ""}
      </p>

      {!hasData ? (
        <Card className="mb-3">
          <p className="text-sm text-muted-foreground">
            Collecting data — no visits recorded for this site in this period yet. Install or verify
            the tracker in the setup guide.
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
        <MetricTile label="Active sessions" value={formatCount(t.activeSessions)} hint="right now" />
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
        <MetricTile
          label="Median visit"
          value={formatDuration(Math.round(t.medianDurationSeconds))}
        />
        <MetricTile
          label="Pages / visit"
          value={t.pagesPerVisit.toFixed(2)}
          delta={d((x) => x.pagesPerVisit)}
        />
        <MetricTile
          label="New vs returning"
          value={`${formatCount(t.newVisitors)} / ${formatCount(t.returningVisitors)}`}
        />
        <MetricTile label="Unique devices" value={formatCount(t.uniqueDevices)} />
        <MetricTile
          label="Goal completions"
          value={formatCount(t.goalCompletions)}
          delta={d((x) => x.goalCompletions)}
        />
        <MetricTile label="JS errors" value={formatCount(t.jsErrors)} />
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

      {BREAKDOWNS.map((b) => (
        <RankedCards key={b.id} title={b.label} rows={data.breakdowns[b.id] ?? []} />
      ))}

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

/** Mobile-first ranked list: cards with an inline share bar, expandable. */
function RankedCards({ title, rows }: { title: string; rows: BreakdownRow[] }) {
  const [expanded, setExpanded] = useState(false);
  const visible = expanded ? rows : rows.slice(0, 5);
  const max = Math.max(...rows.map((r) => r.pageviews || r.visitors), 1);

  return (
    <>
      <SectionTitle>{title}</SectionTitle>
      <div className="overflow-hidden rounded-2xl border border-hairline bg-surface">
        {rows.length === 0 ? (
          <p className="px-4 py-6 text-center text-sm text-muted-foreground">
            Collecting data for this period.
          </p>
        ) : (
          visible.map((row, i) => (
            <div key={row.key} className={cn("relative px-4 py-3", i > 0 && "border-t border-hairline")}>
              <div
                className="absolute inset-y-0 left-0 bg-positive-soft"
                style={{ width: `${((row.pageviews || row.visitors) / max) * 100}%` }}
                aria-hidden
              />
              <div className="relative flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{row.key}</p>
                  <p className="text-[11px] text-muted-foreground tabular-nums">
                    {formatCount(row.visitors)} visitors
                    {row.bounceRate > 0 ? ` · ${formatPct(row.bounceRate, 0)} bounce` : ""}
                    {row.avgDuration > 0 ? ` · ${formatDuration(Math.round(row.avgDuration))}` : ""}
                  </p>
                </div>
                <p className="shrink-0 text-sm font-semibold tabular-nums">
                  {formatCount(row.pageviews || row.sessions)}
                </p>
              </div>
            </div>
          ))
        )}
        {rows.length > 5 ? (
          <button
            onClick={() => setExpanded((v) => !v)}
            className="flex min-h-11 w-full items-center justify-center gap-1 border-t border-hairline text-xs font-medium text-muted-foreground"
          >
            {expanded ? "Show less" : `Show all ${rows.length}`}
            <ChevronDown className={cn("size-3.5 transition-transform", expanded && "rotate-180")} />
          </button>
        ) : null}
      </div>
    </>
  );
}

export { Delta };
