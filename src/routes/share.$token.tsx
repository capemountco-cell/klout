import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis } from "recharts";

import { Card, Loading, MetricTile } from "@/components/data-bits";
import { formatCount, formatMoney, formatPct } from "@/lib/metrics";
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

  return (
    <div className="min-h-dvh bg-background">
      <main className="mx-auto w-full max-w-md px-4 pb-10 pt-[calc(1.5rem+env(safe-area-inset-top))]">
        {isPending ? (
          <Loading rows={4} />
        ) : !data ? (
          <Card>
            <h1 className="text-base font-semibold">This shared dashboard is no longer available.</h1>
          </Card>
        ) : (
          <>
            <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
              {data.siteLabel}
            </p>
            <h1 className="mt-1 text-[22px] font-semibold leading-tight tracking-tight">
              {data.title}
            </h1>
            <p className="mt-1 text-xs text-muted-foreground">
              {rangeLabel(data.rangeKind, data.rangeId, data.from, data.to)} · updated{" "}
              {new Date(data.updatedAt).toLocaleTimeString()}
              {data.expiresAt
                ? ` · expires ${new Date(data.expiresAt).toLocaleDateString()}`
                : ""}
            </p>

            <div className="mt-4 grid grid-cols-2 gap-3">
              {data.metrics
                .filter((m) => m !== "trend")
                .map((m) => (
                  <MetricTile key={m} label={metricLabel(m)} value={renderValue(m, data)} />
                ))}
            </div>

            {data.metrics.includes("trend") ? (
              <Card className="mt-3 px-2 pb-2 pt-4">
                <div className="h-40 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={data.trend} margin={{ left: 8, right: 8, top: 4, bottom: 0 }}>
                      <defs>
                        <linearGradient id="shareTrend" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="var(--color-positive)" stopOpacity={0.35} />
                          <stop offset="100%" stopColor="var(--color-positive)" stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <XAxis
                        dataKey="bucket"
                        tickFormatter={(v: string) =>
                          new Date(v).toLocaleDateString(undefined, {
                            month: "numeric",
                            day: "numeric",
                          })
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
                        formatter={(value: number) => [formatCount(value), "Visitors"]}
                      />
                      <Area
                        type="monotone"
                        dataKey="value"
                        stroke="var(--color-positive)"
                        strokeWidth={2}
                        fill="url(#shareTrend)"
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </Card>
            ) : null}
          </>
        )}
      </main>
    </div>
  );
}

function renderValue(metric: ShareMetric, data: Payload): string {
  const value = data.values[metric] ?? 0;
  switch (metric) {
    case "revenue":
    case "rpv":
      return formatMoney(value, data.currency);
    case "conversion_rate":
      return formatPct(value, 2);
    default:
      return formatCount(value);
  }
}
