import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";

import { AppShell } from "@/components/app-shell";
import { AttributionNote } from "@/components/attribution";
import { Card, Loading } from "@/components/data-bits";
import { FunnelsView } from "@/components/funnels-view";
import { DataNotices, GoogleMark } from "@/components/google-connect";
import { formatMoney } from "@/lib/metrics";
import { useScope } from "@/lib/scope";
import { getRichInsights } from "@/lib/stats.functions";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/insights")({
  head: () => ({
    meta: [
      { title: "Insights & funnels — where your revenue comes from" },
      {
        name: "description",
        content:
          "Evidence-backed insights on revenue opportunities, channels, landing pages and funnel leakage, with sample sizes and confidence.",
      },
      { property: "og:title", content: "Insights & funnels" },
      {
        property: "og:description",
        content: "Evidence-backed revenue insights and funnel conversion analysis.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: InsightsPage,
});

const CONFIDENCE_LABEL = {
  low: "Low confidence",
  medium: "Medium confidence",
  high: "High confidence",
} as const;

function InsightsPage() {
  const scope = useScope();
  const [tab, setTab] = useState<"insights" | "funnels">("insights");

  return (
    <AppShell
      title="Insights"
      subtitle={scope.activeSite?.name ?? "Select a website"}
      showAttribution
    >
      <div className="mb-3 flex items-center rounded-full border border-hairline bg-surface p-0.5">
        {(["insights", "funnels"] as const).map((id) => (
          <button
            key={id}
            onClick={() => setTab(id)}
            className={cn(
              "min-h-11 flex-1 rounded-full text-xs font-medium capitalize transition-colors",
              tab === id ? "bg-primary text-primary-foreground" : "text-muted-foreground",
            )}
          >
            {id}
          </button>
        ))}
      </div>

      {tab === "insights" ? (
        <InsightList />
      ) : scope.activeSites.some((s) => s.gaPropertyId) ? (
        <GaFunnelsNote />
      ) : (
        <FunnelsView />
      )}
    </AppShell>
  );
}

function InsightList() {
  const scope = useScope();
  const fetchInsights = useServerFn(getRichInsights);

  const { data, isPending } = useQuery({
    queryKey: [
      "rich-insights",
      scope.siteIds.join(","),
      scope.range,
      scope.periodOffset,
      scope.model,
    ],
    queryFn: () =>
      fetchInsights({
        data: {
          siteIds: scope.siteIds,
          from: scope.from,
          to: scope.to,
          model: scope.model,
          siteLabel: scope.activeSite?.name ?? "Selected site",
          periodLabel: scope.periodLabel,
        },
      }),
    enabled: scope.siteIds.length > 0,
    staleTime: 60_000,
  });

  if (isPending) return <Loading rows={4} />;

  const insights = data?.insights ?? [];
  const needsConnect = data?.notices.some((n) => n.kind === "connect") ?? false;

  return (
    <>
      <DataNotices notices={data?.notices ?? []} className="mb-3" />
      <AttributionNote />
      {needsConnect ? null : insights.length === 0 ? (
        <Card className="mt-3">
          <p className="text-sm font-medium">Collecting more data</p>
          <p className="mt-1 text-sm text-muted-foreground">
            There isn't enough traffic in {scope.periodLabel.toLowerCase()} to draw a reliable
            conclusion yet. Insights appear automatically once the sample is big enough.
          </p>
        </Card>
      ) : (
        <div className="mt-3 space-y-3">
          {insights.map((insight) => (
            <Card key={insight.id} className="space-y-2">
              <div className="flex items-start justify-between gap-2">
                <p className="text-sm font-semibold">{insight.title}</p>
                <span
                  className={cn(
                    "shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium capitalize",
                    insight.severity === "risk"
                      ? "bg-negative-soft text-negative"
                      : insight.severity === "opportunity"
                        ? "bg-positive-soft text-positive"
                        : "bg-muted text-muted-foreground",
                  )}
                >
                  {insight.severity}
                </span>
              </div>

              <p className="text-sm text-muted-foreground">{insight.finding}</p>

              {insight.numbers.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {insight.numbers.map((n) => (
                    <span
                      key={n}
                      className="rounded-full bg-muted px-2 py-0.5 text-[11px] tabular-nums"
                    >
                      {n}
                    </span>
                  ))}
                </div>
              ) : null}

              <p className="text-sm">
                <span className="font-medium">Do this: </span>
                {insight.recommendation}
              </p>

              <p className="text-[11px] text-muted-foreground">
                {insight.siteLabel} · {insight.periodLabel} · sample {insight.sampleSize} ·{" "}
                {CONFIDENCE_LABEL[insight.confidence]}
                {insight.impactMinor > 0
                  ? ` · est. impact ${formatMoney(insight.impactMinor, scope.currency, { compact: true })}`
                  : ""}
              </p>
            </Card>
          ))}
          <p className="px-1 text-[11px] text-muted-foreground">
            Insights describe correlations in your own
            {data?.source === "ga4" ? " Google Analytics" : " tracked"} data, not proven causes.
            Test changes before assuming impact.
          </p>
        </div>
      )}
    </>
  );
}

/** GA4 funnels live in GA's Explorations; the Data API has no stable funnel report. */
function GaFunnelsNote() {
  return (
    <Card className="space-y-2">
      <div className="flex items-center gap-2">
        <GoogleMark />
        <p className="text-sm font-semibold">Funnels for Google Analytics sites</p>
      </div>
      <p className="text-sm text-muted-foreground">
        Google's reporting API doesn't offer a stable funnel report yet, so step-by-step funnels
        aren't shown here for GA sites. Build them in Google Analytics under Explore → Funnel
        exploration.
      </p>
      <p className="text-sm text-muted-foreground">
        The Insights tab still flags weak landing pages, channels and key events from your GA data.
      </p>
    </Card>
  );
}
