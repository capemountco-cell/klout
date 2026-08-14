import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";

import { AppShell } from "@/components/app-shell";
import { AttributionNote } from "@/components/attribution";
import { Card, Loading, SectionTitle } from "@/components/data-bits";
import { pageTitle } from "@/lib/brand";
import { getDashboard, getFunnels } from "@/lib/analytics.functions";
import { formatCount, formatMoney, formatPct } from "@/lib/metrics";
import { scopeKey, useScope } from "@/lib/scope";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/insights")({
  head: () => ({
    meta: [
      { title: pageTitle("Insights") },
      {
        name: "description",
        content: "Prioritized, money-ranked insights about what to fix and what to scale.",
      },
      { property: "og:title", content: pageTitle("Insights") },
      { property: "og:description", content: "What to do next, ranked by revenue impact." },
    ],
  }),
  component: InsightsPage,
});

const SEVERITY: Record<string, string> = {
  opportunity: "bg-positive-soft text-positive",
  risk: "bg-destructive/10 text-negative",
  info: "bg-muted text-muted-foreground",
};

function InsightsPage() {
  const scope = useScope();
  const fetchDashboard = useServerFn(getDashboard);
  const fetchFunnels = useServerFn(getFunnels);
  const payload = {
    siteIds: scope.siteIds,
    from: scope.from,
    to: scope.to,
    model: scope.model,
  };

  const { data, isPending } = useQuery({
    queryKey: ["dashboard", ...scopeKey(scope)],
    queryFn: () => fetchDashboard({ data: payload }),
    enabled: scope.siteIds.length > 0,
    staleTime: 30_000,
  });

  const funnels = useQuery({
    queryKey: ["funnels", ...scopeKey(scope)],
    queryFn: () => fetchFunnels({ data: payload }),
    enabled: scope.siteIds.length > 0,
    staleTime: 30_000,
  });

  const currency = data?.summary.currency ?? scope.currency;

  return (
    <AppShell title="Insights" subtitle="Ranked by revenue impact">
      <AttributionNote className="mb-4" />
      {isPending || !data ? (
        <Loading rows={4} />
      ) : (
        <div className="space-y-3">
          {data.insights.map((insight) => (
            <Card key={insight.id} className="space-y-2">
              <div className="flex items-start justify-between gap-3">
                <span
                  className={cn(
                    "rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider",
                    SEVERITY[insight.severity],
                  )}
                >
                  {insight.severity}
                </span>
                {insight.impactMinor > 0 ? (
                  <span className="text-sm font-semibold tabular-nums">
                    {formatMoney(insight.impactMinor, currency, { compact: true })}
                  </span>
                ) : null}
              </div>
              <h3 className="text-[15px] font-semibold leading-snug">{insight.title}</h3>
              <p className="text-sm leading-relaxed text-muted-foreground">{insight.body}</p>
              <p className="text-sm font-medium">{insight.action}</p>
            </Card>
          ))}
        </div>
      )}

      <SectionTitle hint="ordered steps">Funnels</SectionTitle>
      {funnels.isPending ? (
        <Loading rows={2} />
      ) : funnels.data && funnels.data.length > 0 ? (
        <div className="space-y-3">
          {funnels.data.map((funnel) => (
            <Card key={funnel.id} className="space-y-3">
              <h3 className="text-sm font-semibold">{funnel.name}</h3>
              {funnel.steps.map((step) => (
                <div key={step.position} className="space-y-1">
                  <div className="flex items-baseline justify-between gap-3 text-xs">
                    <span className="truncate font-medium">{step.label}</span>
                    <span className="tabular-nums text-muted-foreground">
                      {formatCount(step.entered)} · {formatPct(step.overallConversion, 0)}
                    </span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-muted">
                    <div
                      className="h-full rounded-full bg-positive"
                      style={{ width: `${Math.max(step.overallConversion * 100, 1)}%` }}
                    />
                  </div>
                  {step.position > 1 && step.dropOff > 0 ? (
                    <p className="text-[11px] text-negative">
                      {formatPct(step.dropOff, 0)} drop-off from the previous step
                    </p>
                  ) : null}
                </div>
              ))}
            </Card>
          ))}
        </div>
      ) : (
        <p className="px-1 py-6 text-center text-sm text-muted-foreground">
          No funnels defined for the selected sites yet.
        </p>
      )}
    </AppShell>
  );
}
