import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis } from "recharts";

import { AppShell } from "@/components/app-shell";
import { AttributionNote } from "@/components/attribution";
import { ExplainButton } from "@/components/attribution-trace";
import { BreakdownList, Card, Loading, MetricTile, SectionTitle } from "@/components/data-bits";
import { ShareButton } from "@/components/share-sheet";
import { pageTitle } from "@/lib/brand";
import { getDashboard } from "@/lib/analytics.functions";
import {
  formatCount,
  formatDuration,
  formatMoney,
  formatPct,
} from "@/lib/metrics";
import { scopeKey, useScope } from "@/lib/scope";
import { cn } from "@/lib/utils";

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

const TABS = [
  { id: "sources", label: "Sources" },
  { id: "campaigns", label: "Campaigns" },
  { id: "landings", label: "Landing pages" },
  { id: "referrers", label: "Referrers" },
  { id: "countries", label: "Countries" },
  { id: "devices", label: "Devices" },
] as const;

function DashboardPage() {
  const scope = useScope();
  const fetchDashboard = useServerFn(getDashboard);
  const [tab, setTab] = useState<(typeof TABS)[number]["id"]>("sources");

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
          <MetricTile
            label="Revenue"
            value={formatMoney(data.summary.revenueMinor, currency, { compact: true })}
            delta={data.deltas.revenue}
            hint={`${formatCount(data.summary.purchases)} orders`}
            emphasis
          />
          <div className="mt-1 flex justify-end gap-2">
            <ShareButton />
            <ExplainButton
              target={{ kind: "total" }}
              label="Explain how total revenue is attributed"
            />
          </div>

          <div className="mt-3 grid grid-cols-2 gap-3">
            <MetricTile
              label="Revenue / visitor"
              value={formatMoney(data.summary.rpvMinor, currency)}
              delta={data.deltas.rpv}
            />
            <MetricTile
              label="Conversion"
              value={formatPct(data.summary.conversionRate, 2)}
              delta={data.deltas.conversion}
            />
            <MetricTile
              label="AOV"
              value={formatMoney(data.summary.aovMinor, currency)}
              delta={data.deltas.aov}
            />
            <MetricTile
              label="LTV / customer"
              value={formatMoney(data.summary.ltvMinor, currency)}
              hint={`${formatCount(data.summary.payingCustomers)} buyers`}
            />
          </div>

          <Card className="mt-3 px-2 pb-2 pt-4">
            <div className="h-40 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={data.series} margin={{ left: 8, right: 8, top: 4, bottom: 0 }}>
                  <defs>
                    <linearGradient id="rev" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="var(--color-positive)" stopOpacity={0.35} />
                      <stop offset="100%" stopColor="var(--color-positive)" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <XAxis
                    dataKey="bucket"
                    tickFormatter={(v: string) =>
                      new Date(v).toLocaleDateString(undefined, { month: "numeric", day: "numeric" })
                    }
                    tickLine={false}
                    axisLine={false}
                    minTickGap={28}
                    tick={{ fontSize: 10, fill: "var(--color-muted-foreground)" }}
                  />
                  <Tooltip
                    contentStyle={{
                      borderRadius: 12,
                      border: "1px solid var(--color-hairline)",
                      fontSize: 12,
                    }}
                    labelFormatter={(v: string) => new Date(v).toLocaleString()}
                    formatter={(value: number) => [formatMoney(value, currency), "Revenue"]}
                  />
                  <Area
                    type="monotone"
                    dataKey="revenueMinor"
                    stroke="var(--color-positive)"
                    strokeWidth={2}
                    fill="url(#rev)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </Card>

          <div className="mt-3 grid grid-cols-3 gap-3">
            <MetricTile
              label="Visitors"
              value={formatCount(data.summary.visitors)}
              delta={data.deltas.visitors}
            />
            <MetricTile label="Bounce" value={formatPct(data.summary.bounceRate, 0)} />
            <MetricTile
              label="Avg. session"
              value={formatDuration(data.summary.avgDurationSeconds)}
            />
          </div>

          <SectionTitle hint={`ranked by revenue`}>Where revenue came from</SectionTitle>
          <div className="mb-2 flex gap-1.5 overflow-x-auto no-scrollbar">
            {TABS.map((t) => (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                className={cn(
                  "shrink-0 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors",
                  tab === t.id
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-hairline bg-surface text-muted-foreground",
                )}
              >
                {t.label}
              </button>
            ))}
          </div>
          <BreakdownList
            rows={data[tab]}
            currency={currency}
            onExplain={(key) => ({
              dimension:
                tab === "sources" ? "source" : tab === "campaigns" ? "campaign" : "landing",
              key,
            })}
          />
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
