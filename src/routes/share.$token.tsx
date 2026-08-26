import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";

import { Card, Loading } from "@/components/data-bits";
import { TrendChart } from "@/components/trend-chart";
import { formatMetric, type MetricFormat } from "@/lib/dashboard-metrics";
import { metricLabel, rangeLabel, type ShareMetric } from "@/lib/share-metrics";

export const Route = createFileRoute("/share/$token")({
  head: () => ({
    meta: [
      { title: "Shared dashboard" },
      { name: "description", content: "A read-only shared analytics dashboard." },
      { name: "robots", content: "noindex, nofollow" },
      { name: "referrer", content: "no-referrer" },
      { property: "og:title", content: "Shared dashboard" },
      { property: "og:description", content: "A read-only shared analytics dashboard." },
    ],
  }),
  component: SharePage,
});

type Payload = {
  status: "ok";
  title: string;
  siteLabel: string;
  rangeKind: string;
  rangeId: string;
  from: string;
  to: string;
  expiresAt: string | null;
  updatedAt: string;
  currency: string;
  metrics: ShareMetric[];
  values: Partial<Record<ShareMetric, number>>;
  trend: { bucket: string; value: number }[];
};

/** How a shared metric should be rendered. Mirrors the owner's dashboard. */
function metricFormat(metric: ShareMetric): MetricFormat {
  switch (metric) {
    case "revenue":
    case "rpv":
      return "money";
    case "conversion_rate":
      return "percent";
    default:
      return "count";
  }
}

function SharePage() {
  const { token } = Route.useParams();

  const { data, isPending } = useQuery({
    queryKey: ["shared-dashboard", token],
    queryFn: async (): Promise<Payload | null> => {
      const res = await fetch(`/api/public/share?token=${encodeURIComponent(token)}`, {
        cache: "no-store",
        referrerPolicy: "no-referrer",
      });
      if (!res.ok) return null;
      const json = (await res.json()) as Payload | { status: "unavailable" };
      return json.status === "ok" ? json : null;
    },
    staleTime: 30_000,
    retry: false,
    refetchInterval: 60_000,
  });

  const shown = data?.metrics.filter((m) => m !== "trend") ?? [];

  return (
    <div className="min-h-dvh bg-background">
      <main className="mx-auto w-full max-w-3xl px-4 pb-12 pt-[calc(1.5rem+env(safe-area-inset-top))] lg:max-w-[1200px] lg:px-8">
        {isPending ? (
          <Loading rows={4} />
        ) : !data ? (
          <Card>
            <h1 className="text-base font-semibold">
              This shared dashboard is no longer available.
            </h1>
          </Card>
        ) : (
          <>
            <header className="mb-4">
              <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
                {data.siteLabel}
              </p>
              <h1 className="mt-1 text-[26px] font-semibold leading-tight tracking-tight">
                {data.title}
              </h1>
              <p className="mt-1 text-xs text-muted-foreground">
                {rangeLabel(data.rangeKind, data.rangeId, data.from, data.to)} · updated{" "}
                {new Date(data.updatedAt).toLocaleTimeString()}
                {data.expiresAt
                  ? ` · expires ${new Date(data.expiresAt).toLocaleDateString()}`
                  : ""}
              </p>
            </header>

            {/* The owner's strip with the columns they withheld removed --
                same cells, same type, just fewer of them. Nothing is
                selectable here: a shared view carries one series, so a
                clickable metric would promise a chart it cannot draw. */}
            {shown.length > 0 ? (
              <div
                className="grid gap-px overflow-hidden rounded-2xl border border-hairline bg-hairline"
                style={{
                  gridTemplateColumns: `repeat(auto-fit, minmax(${shown.length > 2 ? "160px" : "220px"}, 1fr))`,
                }}
              >
                {shown.map((m) => (
                  <div
                    key={m}
                    className="flex min-h-[92px] flex-col justify-center gap-1 bg-surface px-4 py-3"
                  >
                    <span className="text-[11px] font-medium uppercase tracking-[0.1em] text-muted-foreground">
                      {metricLabel(m)}
                    </span>
                    <span className="text-[22px] font-semibold leading-7 tracking-tight tabular-nums">
                      {formatMetric(data.values[m] ?? 0, metricFormat(m), data.currency, {
                        compact: true,
                      })}
                    </span>
                  </div>
                ))}
              </div>
            ) : null}

            {data.metrics.includes("trend") ? (
              <div className="mt-3 rounded-2xl border border-hairline bg-surface p-4">
                <div className="mb-1 flex items-baseline gap-2">
                  <h2 className="text-[13px] font-semibold tracking-tight">Visitors</h2>
                  <span className="text-[11px] text-muted-foreground">over the shared period</span>
                </div>
                <TrendChart
                  data={data.trend}
                  label="Visitors"
                  format="count"
                  currency={data.currency}
                  height={260}
                />
              </div>
            ) : null}
          </>
        )}
      </main>
    </div>
  );
}
