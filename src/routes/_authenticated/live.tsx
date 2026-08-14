import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";

import { AppShell } from "@/components/app-shell";
import { Card, Loading, MetricTile, SectionTitle } from "@/components/data-bits";
import { pageTitle } from "@/lib/brand";
import { getRealtime } from "@/lib/analytics.functions";
import { formatCount, formatMoney } from "@/lib/metrics";
import { useScope } from "@/lib/scope";

export const Route = createFileRoute("/_authenticated/live")({
  head: () => ({
    meta: [
      { title: pageTitle("Live") },
      { name: "description", content: "Live visitors, pages and purchases from the last 30 minutes." },
      { property: "og:title", content: pageTitle("Live") },
      { property: "og:description", content: "Watch revenue land in real time." },
    ],
  }),
  component: LivePage,
});

function timeAgo(iso: string): string {
  const seconds = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (seconds < 60) return `${seconds}s ago`;
  return `${Math.round(seconds / 60)}m ago`;
}

function LivePage() {
  const scope = useScope();
  const fetchRealtime = useServerFn(getRealtime);

  const { data, isPending } = useQuery({
    queryKey: ["realtime", scope.siteIds.join(",")],
    queryFn: () => fetchRealtime({ data: { siteIds: scope.siteIds } }),
    enabled: scope.siteIds.length > 0,
    refetchInterval: 10_000,
    refetchIntervalInBackground: false,
  });

  return (
    <AppShell title="Live" subtitle="Updating every 10 seconds" showScope={false}>
      {isPending || !data ? (
        <Loading rows={3} />
      ) : (
        <>
          <div className="grid grid-cols-3 gap-3">
            <MetricTile label="Active now" value={formatCount(data.activeVisitors)} />
            <MetricTile label="Views / 30m" value={formatCount(data.viewsLast30Min)} />
            <MetricTile
              label="Revenue / 30m"
              value={formatMoney(data.revenueMinor, data.currency, { compact: true })}
            />
          </div>

          <SectionTitle>Top pages right now</SectionTitle>
          <Card className="divide-y divide-hairline p-0">
            {data.topPages.length === 0 ? (
              <p className="p-4 text-center text-sm text-muted-foreground">Quiet at the moment.</p>
            ) : (
              data.topPages.map((page) => (
                <div key={page.path} className="flex items-center justify-between gap-3 px-4 py-3">
                  <span className="truncate text-sm">{page.path}</span>
                  <span className="text-sm font-medium tabular-nums">{page.views}</span>
                </div>
              ))
            )}
          </Card>

          {data.purchases.length > 0 ? (
            <>
              <SectionTitle>Purchases</SectionTitle>
              <Card className="divide-y divide-hairline p-0">
                {data.purchases.map((p) => (
                  <div key={p.orderId} className="flex items-center justify-between gap-3 px-4 py-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">{p.orderId}</p>
                      <p className="text-[11px] text-muted-foreground">{timeAgo(p.at)}</p>
                    </div>
                    <span className="text-sm font-semibold text-positive tabular-nums">
                      {formatMoney(p.amountMinor, p.currency)}
                    </span>
                  </div>
                ))}
              </Card>
            </>
          ) : null}

          <SectionTitle>Activity feed</SectionTitle>
          <Card className="divide-y divide-hairline p-0">
            {data.feed.length === 0 ? (
              <p className="p-4 text-center text-sm text-muted-foreground">No events yet.</p>
            ) : (
              data.feed.map((event, i) => (
                <div key={`${event.at}-${i}`} className="flex items-center gap-3 px-4 py-2.5">
                  <span className="size-1.5 shrink-0 rounded-full bg-positive" />
                  <span className="min-w-0 flex-1 truncate text-sm">{event.label}</span>
                  <span className="shrink-0 text-[11px] text-muted-foreground">
                    {timeAgo(event.at)}
                  </span>
                </div>
              ))
            )}
          </Card>
        </>
      )}
    </AppShell>
  );
}
