import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";

import { AppShell } from "@/components/app-shell";
import { AttributionNote } from "@/components/attribution";
import { ExplainButton } from "@/components/attribution-trace";
import { Loading } from "@/components/data-bits";
import { DimensionCard } from "@/components/dimension-card";
import { DataNotices } from "@/components/google-connect";
import { MetricStrip } from "@/components/metric-strip";
import { ShareButton } from "@/components/share-sheet";
import { TrendChart } from "@/components/trend-chart";
import { pageTitle } from "@/lib/brand";
import { getDashboard } from "@/lib/analytics.functions";
import {
  CHARTABLE_METRICS,
  DASHBOARD_METRICS,
  metricById,
  type MetricId,
} from "@/lib/dashboard-metrics";
import { formatCount, formatDuration, formatPct } from "@/lib/metrics";
import { scopeKey, useScope } from "@/lib/scope";

export const Route = createFileRoute("/_authenticated/dashboard")({
  head: () => ({
    meta: [
      { title: pageTitle("Revenue") },
      { name: "description", content: "Revenue, RPV, AOV and LTV for every site you track." },
      { property: "og:title", content: pageTitle("Revenue") },
      { property: "og:description", content: "Revenue-first analytics for your sites." },
    ],
  }),
  component: DashboardPage,
});

/** The six breakdowns, and which of them support an attribution trace. */
const DIMENSIONS = [
  { id: "sources", title: "Sources", explain: "source" },
  { id: "campaigns", title: "Campaigns", explain: "campaign" },
  { id: "landings", title: "Landing pages", explain: "landing" },
  { id: "referrers", title: "Referrers", explain: null },
  { id: "countries", title: "Countries", explain: null },
  { id: "devices", title: "Devices", explain: null },
] as const;

function DashboardPage() {
  const scope = useScope();
  const fetchDashboard = useServerFn(getDashboard);
  const [metric, setMetric] = useState<MetricId>("revenue");
  // The strip only offers chartable metrics, so this always resolves.
  const active = CHARTABLE_METRICS.find((m) => m.id === metric) ?? CHARTABLE_METRICS[0]!;
  const [expanded, setExpanded] = useState<string | null>(null);

  const { data, isPending } = useQuery({
    queryKey: ["dashboard", ...scopeKey(scope)],
    queryFn: () =>
      fetchDashboard({
        data: { siteIds: scope.siteIds, from: scope.from, to: scope.to, model: scope.model },
      }),
    enabled: scope.siteIds.length > 0,
    staleTime: 30_000,
  });

  const currency = data?.summary.currency ?? scope.currency;
  // GA reports aggregates, never individual purchases, so a purchase-by-
  // purchase attribution trace isn't possible for GA sites.
  const isGa = data?.source === "ga4";

  return (
    <AppShell
      title="Revenue"
      subtitle={scope.activeSite?.name ?? "No site selected"}
      showAttribution
      showPeriodNav
    >
      {isPending || !data ? (
        <Loading rows={4} />
      ) : (
        <>
          <DataNotices notices={data.notices} className="mb-3" />

          <MetricStrip
            metrics={DASHBOARD_METRICS}
            summary={data.summary}
            deltas={data.deltas}
            selected={metric}
            onSelect={setMetric}
          />

          <div className="mt-3 rounded-2xl border border-hairline bg-surface p-4">
            <div className="mb-1 flex items-center justify-between gap-3">
              <div className="flex items-baseline gap-2">
                <h2 className="text-[13px] font-semibold tracking-tight">
                  {metricById(metric).label}
                </h2>
                <span className="text-[11px] text-muted-foreground">over the selected period</span>
              </div>
              <div className="flex items-center gap-2">
                <ShareButton />
                {isGa ? null : (
                  <ExplainButton
                    target={{ kind: "total" }}
                    label="Explain how total revenue is attributed"
                  />
                )}
              </div>
            </div>
            <TrendChart
              data={data.series.map((p) => ({
                bucket: p.bucket,
                value: active.series(p),
              }))}
              label={active.label}
              format={active.format}
              currency={currency}
              ghosts={CHARTABLE_METRICS.filter((m) => m.id !== metric).map((m) => ({
                label: m.label,
                format: m.format,
                points: data.series.map((p) => ({ bucket: p.bucket, value: m.series(p) })),
              }))}
              height={260}
            />
            <div className="mt-2 flex items-center gap-4 text-[11px] text-muted-foreground">
              <span className="flex items-center gap-1.5">
                <span aria-hidden className="size-1.5 rounded-[2px] bg-positive" />
                {active.label}
              </span>
              <span className="flex items-center gap-1.5">
                <span
                  aria-hidden
                  className="size-1.5 rounded-[2px]"
                  style={{ background: "var(--color-chart-ghost)" }}
                />
                Other metrics · shape only, not to axis
              </span>
            </div>
            <dl className="mt-2 flex flex-wrap gap-x-6 gap-y-1 border-t border-hairline pt-3 text-[11px] text-muted-foreground">
              <div className="flex gap-1.5">
                <dt>Orders</dt>
                <dd className="font-medium tabular-nums text-foreground">
                  {formatCount(data.summary.purchases)}
                </dd>
              </div>
              <div className="flex gap-1.5">
                <dt>Bounce</dt>
                <dd className="font-medium tabular-nums text-foreground">
                  {formatPct(data.summary.bounceRate, 0)}
                </dd>
              </div>
              <div className="flex gap-1.5">
                <dt>Avg. session</dt>
                <dd className="font-medium tabular-nums text-foreground">
                  {formatDuration(data.summary.avgDurationSeconds)}
                </dd>
              </div>
            </dl>
          </div>

          <div className="mt-3 grid grid-cols-1 items-start gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {DIMENSIONS.map((d) => (
              <DimensionCard
                key={d.id}
                title={isGa && d.id === "referrers" ? "Source / medium" : d.title}
                rows={data[d.id]}
                currency={currency}
                expanded={expanded === d.id}
                onToggleExpand={() => setExpanded((e) => (e === d.id ? null : d.id))}
                {...(d.explain && !isGa
                  ? { onExplain: (key: string) => ({ dimension: d.explain, key }) }
                  : {})}
              />
            ))}
          </div>

          <AttributionNote className="mt-3" />

          {data.summary.mixedCurrency ? (
            <p className="mt-3 rounded-xl bg-muted p-3 text-[11px] text-muted-foreground">
              These sites report in different currencies. Totals only include {currency} so amounts
              are never blended.
            </p>
          ) : null}
        </>
      )}
    </AppShell>
  );
}
