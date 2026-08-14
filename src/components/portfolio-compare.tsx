import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useMemo, useState } from "react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import { AttributionNote } from "@/components/attribution";
import { Card } from "@/components/data-bits";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { formatMetric, metricDef, metricValue, PORTFOLIO_METRICS, sumPoints, type MetricId } from "@/lib/portfolio-metrics";
import { resolveRange, type ViewRange } from "@/lib/portfolio-views";
import { getPortfolioRange } from "@/lib/portfolio.functions";
import type { PortfolioPoint } from "@/lib/portfolio.server";
import { cn } from "@/lib/utils";

const SERIES_COLORS = [
  "var(--color-chart-1)",
  "var(--color-chart-2)",
  "var(--color-chart-3)",
  "var(--color-chart-4)",
  "var(--color-chart-5)",
  "var(--color-positive)",
  "var(--color-surge)",
  "var(--color-viral)",
];

/** Compare Websites stays readable only up to this many lines. */
const MAX_LINES = 8;

type Mode = "combined" | "compare" | "normalized";
type SiteLite = { id: string; name: string; domain: string | null; currency: string };

function isoDay(d: Date) {
  return d.toISOString().slice(0, 10);
}

export function PortfolioCompare({
  sites,
  metric: initialMetric,
  initialMode = "compare",
  initialRange,
  onModeChange,
  onRangeChange,
  onClose,
}: {
  sites: SiteLite[];
  metric: MetricId;
  initialMode?: Mode;
  initialRange?: ViewRange;
  onModeChange?: (mode: Mode) => void;
  onRangeChange?: (range: ViewRange) => void;
  onClose: () => void;
}) {
  const fetchRange = useServerFn(getPortfolioRange);
  const [metric, setMetric] = useState<MetricId>(initialMetric);
  const [days, setDays] = useState<7 | 30 | 90 | 0>(
    initialRange?.kind === "relative" && [7, 30, 90].includes(initialRange.days)
      ? (initialRange.days as 7 | 30 | 90)
      : initialRange?.kind === "fixed"
        ? 0
        : 30,
  );
  const [mode, setModeState] = useState<Mode>(initialMode);
  const [hidden, setHidden] = useState<string[]>([]);
  const [currencyFilter, setCurrencyFilter] = useState<string | null>(null);
  const [customFrom, setCustomFrom] = useState(
    initialRange?.kind === "fixed"
      ? initialRange.from
      : isoDay(new Date(Date.now() - 29 * 86_400_000)),
  );
  const [customTo, setCustomTo] = useState(
    initialRange?.kind === "fixed" ? initialRange.to : isoDay(new Date()),
  );

  function setMode(next: Mode) {
    setModeState(next);
    onModeChange?.(next);
  }

  /** Relative selections stay relative in saved views; custom stays fixed. */
  useEffect(() => {
    onRangeChange?.(
      days === 0
        ? { kind: "fixed", from: customFrom, to: customTo }
        : { kind: "relative", days },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [days, customFrom, customTo]);

  const { from, to } = useMemo(
    () =>
      resolveRange(
        days === 0 ? { kind: "fixed", from: customFrom, to: customTo } : { kind: "relative", days },
      ),
    [days, customFrom, customTo],
  );

  const siteIds = sites.map((s) => s.id);
  const query = useQuery({
    queryKey: ["portfolio-range", siteIds.join(","), from, to],
    enabled: siteIds.length > 0,
    queryFn: () => fetchRange({ data: { siteIds, from, to } }),
  });

  const currencies = Array.from(new Set(sites.map((s) => s.currency)));
  const revenueMetric = metricDef(metric).revenue === true;
  const mixedCurrency = revenueMetric && currencies.length > 1;
  /** Mixed currencies are grouped, never silently added together. */
  const currency = (mixedCurrency ? (currencyFilter ?? currencies[0]) : currencies[0]) ?? "USD";

  const byId = useMemo(() => {
    const map = new Map<string, PortfolioPoint[]>();
    for (const row of query.data ?? []) map.set(row.siteId, row.series);
    return map;
  }, [query.data]);

  const days_ = query.data?.[0]?.series.map((p) => p.day) ?? [];
  const visible = sites.filter(
    (s) => !hidden.includes(s.id) && (!mixedCurrency || s.currency === currency),
  );

  /** One labelled total per currency group. */
  const currencyTotals = useMemo(() => {
    if (!mixedCurrency) return [];
    return currencies.map((code) => {
      const points = sites
        .filter((s) => s.currency === code && !hidden.includes(s.id))
        .flatMap((s) => byId.get(s.id) ?? []);
      return { code, value: metricValue(sumPoints(points), metric) };
    });
  }, [mixedCurrency, currencies, sites, hidden, byId, metric]);

  /** Combined: aggregate the raw components first, then derive the metric. */
  const combined = useMemo(() => {
    return days_.map((day, i) => {
      const points = visible
        .map((s) => byId.get(s.id)?.[i])
        .filter((p): p is PortfolioPoint => Boolean(p));
      return { day, value: metricValue(sumPoints(points), metric) };
    });
  }, [days_, visible, byId, metric]);

  const perSite = useMemo(() => {
    return days_.map((day, i) => {
      const row: Record<string, number | string> = { day };
      for (const s of visible) {
        const p = byId.get(s.id)?.[i];
        row[s.id] = p ? metricValue(p, metric) : 0;
      }
      return row;
    });
  }, [days_, visible, byId, metric]);

  /** Normalized: index each site to 100 at the first non-zero day. */
  const normalized = useMemo(() => {
    const bases = new Map<string, number>();
    for (const s of visible) {
      const series = byId.get(s.id) ?? [];
      const base = series.map((p) => metricValue(p, metric)).find((v) => v > 0) ?? 0;
      bases.set(s.id, base);
    }
    return days_.map((day, i) => {
      const row: Record<string, number | string> = { day };
      for (const s of visible) {
        const base = bases.get(s.id) ?? 0;
        const v = byId.get(s.id)?.[i];
        row[s.id] = base > 0 && v ? (metricValue(v, metric) / base) * 100 : 100;
      }
      return row;
    });
  }, [days_, visible, byId, metric]);

  const tooManyLines = mode === "compare" && visible.length > MAX_LINES;

  const totals = useMemo(() => {
    const all = visible.flatMap((s) => byId.get(s.id) ?? []);
    return metricValue(sumPoints(all), metric);
  }, [visible, byId, metric]);

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-semibold">Portfolio comparison</p>
          <p className="truncate text-[11px] text-muted-foreground">
            {sites.length} website{sites.length === 1 ? "" : "s"} · {from} → {to}
          </p>
        </div>
        <Button variant="outline" className="h-11" onClick={onClose}>
          Done
        </Button>
      </div>

      <div className="flex flex-wrap gap-2">
        <Select value={metric} onValueChange={(v) => setMetric(v as MetricId)}>
          <SelectTrigger className="h-11 w-[170px]" aria-label="Comparison metric">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {PORTFOLIO_METRICS.map((m) => (
              <SelectItem key={m.id} value={m.id}>
                {m.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <div className="flex items-center rounded-full border border-hairline bg-surface p-0.5">
          {([7, 30, 90, 0] as const).map((d) => (
            <button
              key={d}
              onClick={() => setDays(d)}
              aria-pressed={days === d}
              className={cn(
                "min-h-9 rounded-full px-3 text-xs font-medium",
                days === d ? "bg-primary text-primary-foreground" : "text-muted-foreground",
              )}
            >
              {d === 0 ? "Custom" : `${d}d`}
            </button>
          ))}
        </div>
      </div>

      {days === 0 ? (
        <div className="flex gap-2">
          <div className="flex-1 space-y-1">
            <Label htmlFor="cmp-from" className="text-[11px]">
              From
            </Label>
            <Input
              id="cmp-from"
              type="date"
              className="h-11"
              value={customFrom}
              onChange={(e) => setCustomFrom(e.target.value)}
            />
          </div>
          <div className="flex-1 space-y-1">
            <Label htmlFor="cmp-to" className="text-[11px]">
              To
            </Label>
            <Input
              id="cmp-to"
              type="date"
              className="h-11"
              value={customTo}
              onChange={(e) => setCustomTo(e.target.value)}
            />
          </div>
        </div>
      ) : null}

      <div className="flex items-center rounded-full border border-hairline bg-surface p-0.5">
        {(
          [
            { id: "combined", label: "Combined" },
            { id: "compare", label: "Compare" },
            { id: "normalized", label: "Normalized" },
          ] as const
        ).map((m) => (
          <button
            key={m.id}
            onClick={() => setMode(m.id)}
            aria-pressed={mode === m.id}
            className={cn(
              "min-h-11 flex-1 rounded-full text-xs font-medium",
              mode === m.id ? "bg-primary text-primary-foreground" : "text-muted-foreground",
            )}
          >
            {m.label}
          </button>
        ))}
      </div>

      {revenueMetric ? <AttributionNote /> : null}

      {mixedCurrency ? (
        <Card className="space-y-2">
          <p className="text-xs text-muted-foreground">
            These websites report in {currencies.join(", ")}. Totals are grouped by currency and
            never added together.
          </p>
          <div className="grid grid-cols-2 gap-2">
            {currencyTotals.map((t) => (
              <div key={t.code} className="rounded-xl border border-hairline p-2">
                <p className="text-[10px] font-medium uppercase tracking-[0.1em] text-muted-foreground">
                  {t.code}
                </p>
                <p className="text-[17px] font-semibold tabular-nums">
                  {formatMetric(t.value, metric, t.code)}
                </p>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {currencies.map((code) => (
              <button
                key={code}
                onClick={() => setCurrencyFilter(code)}
                aria-pressed={code === currency}
                className={cn(
                  "min-h-9 rounded-full border border-hairline px-3 py-1.5 text-xs font-medium",
                  code === currency
                    ? "border-transparent bg-primary text-primary-foreground"
                    : "text-muted-foreground",
                )}
              >
                Chart {code}
              </button>
            ))}
          </div>
        </Card>
      ) : null}

      <Card className="space-y-2">
          {mode === "combined" ? (
            <div>
              <p className="text-[10px] font-medium uppercase tracking-[0.1em] text-muted-foreground">
                {metric === "visitors" ? "Summed site visitors" : metricDef(metric).label} ·
                combined
              </p>
              <p className="text-[22px] font-semibold tabular-nums">
                {formatMetric(totals, metric, currency)}
              </p>
              {metric === "visitors" ? (
                <p className="text-[11px] text-muted-foreground">
                  Visitors are summed per website; people visiting several sites are counted once
                  per site.
                </p>
              ) : null}
            </div>
          ) : null}

          <div className="h-56 w-full">
            {query.isLoading ? (
              <div className="h-full w-full animate-pulse rounded-xl bg-muted" />
            ) : tooManyLines ? (
              <div className="flex h-full flex-col items-center justify-center gap-2 text-center">
                <p className="text-sm text-muted-foreground">
                  {visible.length} lines is too many to read. Use Combined, Normalized, or hide
                  websites in the legend.
                </p>
                <Button variant="outline" className="h-11" onClick={() => setMode("combined")}>
                  Show combined portfolio
                </Button>
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart
                  data={mode === "combined" ? combined : mode === "compare" ? perSite : normalized}
                  margin={{ left: 4, right: 8, top: 6, bottom: 0 }}
                >
                  <CartesianGrid vertical={false} stroke="var(--color-hairline)" />
                  <XAxis
                    dataKey="day"
                    tickLine={false}
                    axisLine={false}
                    minTickGap={28}
                    tick={{ fontSize: 10 }}
                    tickFormatter={(d: string) => d.slice(5)}
                  />
                  <YAxis
                    width={38}
                    tickLine={false}
                    axisLine={false}
                    tick={{ fontSize: 10 }}
                    tickFormatter={(v: number) =>
                      mode === "normalized"
                        ? String(Math.round(v))
                        : formatMetric(v, metric, currency)
                    }
                  />
                  <Tooltip
                    content={({ active, payload, label }) => {
                      if (!active || !payload?.length) return null;
                      return (
                        <div className="rounded-xl border border-hairline bg-surface p-2 text-[11px] shadow-lg">
                          <p className="mb-1 font-medium">{String(label)}</p>
                          {payload.map((entry) => {
                            const id = String(entry.dataKey);
                            const site = sites.find((s) => s.id === id);
                            const raw =
                              mode === "normalized"
                                ? metricValue(
                                    byId.get(id)?.[days_.indexOf(String(label))] ??
                                      ({} as PortfolioPoint),
                                    metric,
                                  )
                                : Number(entry.value);
                            return (
                              <p key={id} className="tabular-nums" style={{ color: entry.color }}>
                                {site?.domain ?? site?.name ?? "Combined"}:{" "}
                                {formatMetric(raw || 0, metric, site?.currency ?? currency)}
                                {mode === "normalized"
                                  ? ` · ${(Number(entry.value) - 100).toFixed(1)}% vs start`
                                  : ""}
                              </p>
                            );
                          })}
                        </div>
                      );
                    }}
                  />
                  {mode === "combined" ? (
                    <Line
                      type="monotone"
                      dataKey="value"
                      stroke="var(--color-chart-1)"
                      strokeWidth={2}
                      dot={false}
                    />
                  ) : (
                    visible.map((s, i) => (
                      <Line
                        key={s.id}
                        type="monotone"
                        dataKey={s.id}
                        name={s.domain ?? s.name}
                        stroke={SERIES_COLORS[i % SERIES_COLORS.length]}
                        strokeWidth={2}
                        dot={false}
                      />
                    ))
                  )}
                </LineChart>
              </ResponsiveContainer>
            )}
          </div>

          {mode !== "combined" ? (
            <div className="flex flex-wrap gap-1.5">
              {sites.map((s, i) => {
                const off = hidden.includes(s.id);
                return (
                  <button
                    key={s.id}
                    onClick={() =>
                      setHidden((prev) =>
                        prev.includes(s.id) ? prev.filter((x) => x !== s.id) : [...prev, s.id],
                      )
                    }
                    aria-pressed={!off}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-full border border-hairline px-2.5 py-1 text-[11px] font-medium",
                      off && "opacity-40",
                    )}
                  >
                    <span
                      className="size-2 rounded-full"
                      style={{
                        backgroundColor:
                          SERIES_COLORS[
                            sites.filter((x) => !hidden.includes(x.id)).indexOf(s) >= 0
                              ? i % SERIES_COLORS.length
                              : i % SERIES_COLORS.length
                          ],
                      }}
                      aria-hidden
                    />
                    {s.domain ?? s.name}
                  </button>
                );
              })}
            </div>
          ) : null}

          {mode === "normalized" ? (
            <p className="text-[11px] text-muted-foreground">
              Each website starts at 100 on the first day it had data, so a 500-visitor site and a
              50,000-visitor site can be compared on trend shape.
            </p>
          ) : null}
      </Card>
    </div>
  );
}
