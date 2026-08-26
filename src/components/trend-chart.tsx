import { useId, useMemo } from "react";
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { formatMetric, toGhostBand, type MetricFormat } from "@/lib/dashboard-metrics";

export type TrendDatum = { bucket: string; value: number };

/** A metric drawn behind the charted one for context. */
export type TrendGhost = { label: string; format: MetricFormat; points: TrendDatum[] };

type Row = Record<string, string | number | null>;

/**
 * The chart under the metric strip, on the dashboard and on a shared view.
 *
 * One blue series for the metric in hand, every other metric behind it as a
 * grey hairline, and a readout that gives you all of them at whichever moment
 * you point at. That last part is the reason to overlay at all: seeing revenue
 * climb while visitors fall is the finding, and it is invisible when the two
 * live in separate charts.
 */
export function TrendChart({
  data,
  label,
  format,
  currency,
  ghosts = [],
  height = 260,
}: {
  data: TrendDatum[];
  label: string;
  format: MetricFormat;
  currency: string;
  ghosts?: TrendGhost[];
  height?: number;
}) {
  const gradientId = useId().replace(/:/g, "");

  const rows = useMemo<Row[]>(() => {
    const domainMax = Math.max(...data.map((d) => d.value), 0);
    const banded = ghosts.map((g) =>
      g.points.length === data.length
        ? toGhostBand(
            g.points.map((p) => p.value),
            domainMax,
          )
        : null,
    );
    return data.map((d, i) => {
      const row: Row = { bucket: d.bucket, value: d.value };
      banded.forEach((series, gi) => {
        if (!series) return;
        row[`g${gi}`] = series[i] ?? null;
        // The real figure rides along so the readout never shows the scaled one.
        row[`raw${gi}`] = ghosts[gi]?.points[i]?.value ?? null;
      });
      return row;
    });
  }, [data, ghosts]);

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
        <ComposedChart data={rows} margin={{ left: 4, right: 12, top: 8, bottom: 0 }}>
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
            content={(props) => {
              const entry = props.payload?.[0]?.payload as Row | undefined;
              if (!props.active || !entry) return null;
              return (
                <div className="rounded-xl border border-hairline bg-surface px-3 py-2 shadow-[0_4px_16px_rgba(0,0,0,0.08)]">
                  <p className="text-[10.5px] text-muted-foreground">
                    {new Date(String(entry["bucket"])).toLocaleString()}
                  </p>
                  <dl className="mt-1.5 flex flex-col gap-1">
                    <Readout
                      label={label}
                      value={formatMetric(Number(entry["value"]), format, currency)}
                      accent
                    />
                    {ghosts.map((g, gi) => {
                      const raw = entry[`raw${gi}`];
                      if (raw === null || raw === undefined) return null;
                      return (
                        <Readout
                          key={g.label}
                          label={g.label}
                          value={formatMetric(Number(raw), g.format, currency)}
                        />
                      );
                    })}
                  </dl>
                </div>
              );
            }}
          />
          {ghosts.map((g, gi) => (
            <Line
              key={g.label}
              type="monotone"
              dataKey={`g${gi}`}
              stroke="var(--color-chart-ghost)"
              strokeWidth={1}
              dot={false}
              activeDot={false}
              isAnimationActive={false}
              connectNulls
            />
          ))}
          <Area
            type="monotone"
            dataKey="value"
            stroke="var(--color-positive)"
            strokeWidth={2}
            fill={`url(#${gradientId})`}
          />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

function Readout({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className="flex items-center gap-2.5">
      <span
        aria-hidden
        className="size-1.5 rounded-[2px]"
        style={{ background: accent ? "var(--color-positive)" : "var(--color-breakdown-medium)" }}
      />
      <dt className={accent ? "flex-1 text-[11px]" : "flex-1 text-[11px] text-muted-foreground"}>
        {label}
      </dt>
      <dd
        className={
          accent
            ? "text-[11.5px] font-semibold tabular-nums"
            : "text-[11.5px] tabular-nums text-muted-foreground"
        }
      >
        {value}
      </dd>
    </div>
  );
}
