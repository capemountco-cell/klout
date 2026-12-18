import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis } from "recharts";

import { Card, Loading, MetricTile, SectionTitle } from "@/components/data-bits";
import { DataNotices } from "@/components/google-connect";
import { getLive } from "@/lib/stats.functions";
import { formatCount, formatMoney } from "@/lib/metrics";
import { useScope } from "@/lib/scope";

function timeAgo(iso: string): string {
  const seconds = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (seconds < 60) return `${seconds}s ago`;
  return `${Math.round(seconds / 60)}m ago`;
}

/** Realtime view. Every number here is "right now", never the date range. */
export function LiveView() {
  const scope = useScope();
  const fetchLive = useServerFn(getLive);

  const { data, isPending } = useQuery({
    queryKey: ["live", scope.siteIds.join(",")],
    queryFn: () => fetchLive({ data: { siteIds: scope.siteIds } }),
    enabled: scope.siteIds.length > 0,
    // GA's realtime API has its own quota, so GA sites poll less often.
    refetchInterval: (query) => (query.state.data?.source === "tracker" ? 10_000 : 30_000),
    refetchIntervalInBackground: false,
    // Keep the previous snapshot on screen so the page never flashes empty.
    placeholderData: (prev) => prev,
  });

  if (isPending || !data) return <Loading rows={4} />;

  const isGa = data.source === "ga4";
  const empty = `Nothing in the last ${data.windowMinutes} minutes.`;

  return (
    <>
      <p className="mb-3 rounded-xl bg-muted p-2.5 text-[11px] text-muted-foreground">
        {isGa
          ? "Realtime from Google Analytics — active users in the last 30 minutes, independent of the selected date range. Refreshes every 30 seconds."
          : "Realtime — the last 5 minutes of activity, independent of the selected date range. Refreshes every 10 seconds."}
      </p>

      <DataNotices notices={data.notices} className="mb-3" />

      <div className="grid grid-cols-2 gap-3">
        <MetricTile
          label={isGa ? "Active users" : "Active visitors"}
          value={formatCount(data.activeVisitors)}
          {...(isGa ? { hint: "last 30 minutes" } : {})}
          emphasis
        />
        {isGa ? null : (
          <MetricTile label="Active sessions" value={formatCount(data.activeSessions)} />
        )}
        <MetricTile label="Views / 5 min" value={formatCount(data.views5)} />
        <MetricTile label="Events / 5 min" value={formatCount(data.events5)} />
        <MetricTile
          label={isGa ? "Key events / 5 min" : "Goals / 5 min"}
          value={formatCount(data.goals5)}
        />
        {isGa ? null : (
          <MetricTile
            label="Revenue / 30 min"
            value={formatMoney(data.revenueMinor, data.currency, { compact: true })}
            hint={`${formatCount(data.purchaseCount)} purchases`}
          />
        )}
      </div>

      <SectionTitle hint={isGa ? "views per minute, last 30 minutes" : "last 30 minutes"}>
        Live traffic
      </SectionTitle>
      <Card className="px-2 pb-2 pt-4">
        <div className="h-32 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={data.series} margin={{ left: 8, right: 8, top: 4, bottom: 0 }}>
              <defs>
                <linearGradient id="liveViews" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--color-positive)" stopOpacity={0.35} />
                  <stop offset="100%" stopColor="var(--color-positive)" stopOpacity={0} />
                </linearGradient>
              </defs>
              <XAxis
                dataKey="bucket"
                tickFormatter={(v: string) =>
                  new Date(v).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })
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
                labelFormatter={(v: string) => new Date(v).toLocaleTimeString()}
                formatter={(value: number) => [value, "Views"]}
              />
              <Area
                type="monotone"
                dataKey="views"
                stroke="var(--color-positive)"
                strokeWidth={2}
                fill="url(#liveViews)"
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </Card>

      {isGa ? (
        <>
          <CountList title="Current pages" hint="by page title" rows={data.pages} empty={empty} />
          <CountList title="Active countries" rows={data.countries} empty={empty} />
          <CountList title="Devices" rows={data.devices} empty={empty} />
          <CountList title="Top events" rows={data.events} empty={empty} />
        </>
      ) : (
        <>
          <CountList title="Current pages" rows={data.pages} empty={empty} />
          <CountList title="Current referrers" rows={data.referrers} empty={empty} />
          <CountList title="Current campaigns" rows={data.campaigns} empty={empty} />
          <CountList title="Active countries" rows={data.countries} empty={empty} />
          <CountList title="Devices" rows={data.devices} empty={empty} />
        </>
      )}

      {isGa ? null : (
        <>
          <SectionTitle hint="sanitized">Recent activity</SectionTitle>
          <Card className="divide-y divide-hairline p-0">
            {data.feed.length === 0 ? (
              <p className="p-4 text-center text-sm text-muted-foreground">Quiet at the moment.</p>
            ) : (
              data.feed.map((event, i) => (
                <div
                  key={`${event.at}-${i}`}
                  className="flex items-center justify-between gap-3 px-4 py-2.5"
                >
                  <span className="min-w-0 flex-1 truncate text-sm">{event.label}</span>
                  <span className="shrink-0 text-[11px] text-muted-foreground">
                    {event.type} · {timeAgo(event.at)}
                  </span>
                </div>
              ))
            )}
          </Card>
        </>
      )}
    </>
  );
}

function CountList({
  title,
  hint,
  rows,
  empty,
}: {
  title: string;
  hint?: string;
  rows: { key: string; count: number }[];
  empty: string;
}) {
  return (
    <>
      <SectionTitle {...(hint ? { hint } : {})}>{title}</SectionTitle>
      <Card className="divide-y divide-hairline p-0">
        {rows.length === 0 ? (
          <p className="p-4 text-center text-sm text-muted-foreground">{empty}</p>
        ) : (
          rows.map((row) => (
            <div key={row.key} className="flex items-center justify-between gap-3 px-4 py-2.5">
              <span className="min-w-0 truncate text-sm">{row.key}</span>
              <span className="shrink-0 text-sm font-medium tabular-nums">{row.count}</span>
            </div>
          ))
        )}
      </Card>
    </>
  );
}
