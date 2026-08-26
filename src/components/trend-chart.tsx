import { useId, useMemo } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { formatMetric, type MetricFormat } from "@/lib/dashboard-metrics";

export type TrendDatum = { bucket: string; value: number };

/**
 * The chart under the metric strip, on the dashboard and on a shared view.
 *
 * It takes points already reduced to `{ bucket, value }` rather than a metric
 * descriptor, because a shared dashboard only ever carries one series and
 * should not have to pretend otherwise. A single blue series on a plain grid:
 * the shape of the line is the information, and a second colour would only
 * compete with it.
 */
export function TrendChart({
  data,
  label,
  format,
  currency,
  height = 260,
}: {
  data: TrendDatum[];
  label: string;
  format: MetricFormat;
  currency: string;
  height?: number;
}) {
  // Two charts on one page must not share a gradient id.
  const gradientId = useId().replace(/:/g, "");

  // Hour buckets need the time; day buckets are noise with it.
  const hourly = useMemo(() => {
    const [first, second] = data;
    if (!first || !second) return false;
    return new Date(second.bucket).getTime() - new Date(first.bucket).getTime() < 86_400_000;
  }, [data]);

  const tick = (v: string) =>
    hourly
      ? new Date(v).toLocaleTimeString(undefined, { hour: "numeric" })
      : new Date(v).toLocaleDateString(undefined, { month: "numeric", day: "numeric" });

  return (
    <div className="w-full" style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ left: 4, right: 12, top: 8, bottom: 0 }}>
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--color-positive)" stopOpacity={0.22} />
              <stop offset="100%" stopColor="var(--color-positive)" stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} stroke="var(--color-hairline)" />
          <XAxis
            dataKey="bucket"
            tickFormatter={tick}
            tickLine={false}
            axisLine={false}
            minTickGap={28}
            tick={{ fontSize: 11, fill: "var(--color-muted-foreground)" }}
          />
          <YAxis
            width={56}
            tickLine={false}
            axisLine={false}
            tick={{ fontSize: 11, fill: "var(--color-muted-foreground)" }}
            tickFormatter={(v: number) => formatMetric(v, format, currency, { compact: true })}
          />
          <Tooltip
            cursor={{ stroke: "var(--color-hairline)" }}
            contentStyle={{
              borderRadius: 12,
              border: "1px solid var(--color-hairline)",
              background: "var(--color-surface)",
              fontSize: 12,
              boxShadow: "0 4px 16px rgba(0, 0, 0, 0.08)",
            }}
            labelFormatter={(v: string) => new Date(v).toLocaleString()}
            formatter={(value: number) => [formatMetric(value, format, currency), label]}
          />
          <Area
            type="monotone"
            dataKey="value"
            stroke="var(--color-positive)"
            strokeWidth={2}
            fill={`url(#${gradientId})`}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
