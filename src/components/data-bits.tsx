import { ArrowDownRight, ArrowUpRight } from "lucide-react";
import type { ReactNode } from "react";

import { formatCount, formatDelta, formatMoney, formatPct } from "@/lib/metrics";
import { ExplainButton } from "@/components/attribution-trace";
import { cn } from "@/lib/utils";

export function Card({
  children,
  className,
  ...rest
}: { children: ReactNode; className?: string } & React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn("rounded-2xl border border-hairline bg-surface p-4", className)}
      {...rest}
    >
      {children}
    </div>
  );
}

export function SectionTitle({ children, hint }: { children: ReactNode; hint?: string }) {
  return (
    <div className="mb-2 mt-6 flex items-baseline justify-between gap-3">
      <h2 className="text-[13px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
        {children}
      </h2>
      {hint ? <span className="text-[11px] text-muted-foreground">{hint}</span> : null}
    </div>
  );
}

export function Delta({ value }: { value: number | null }) {
  if (value === null) return <span className="text-xs text-muted-foreground">new</span>;
  const up = value >= 0;
  const Icon = up ? ArrowUpRight : ArrowDownRight;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-0.5 text-xs font-medium",
        up ? "text-positive" : "text-negative",
      )}
    >
      <Icon className="size-3.5" />
      {formatDelta(value)}
    </span>
  );
}

export function MetricTile({
  label,
  value,
  delta,
  hint,
  emphasis,
}: {
  label: string;
  value: string;
  delta?: number | null;
  hint?: string;
  emphasis?: boolean;
}) {
  return (
    <Card className={cn("flex flex-col gap-1", emphasis && "bg-primary text-primary-foreground")}>
      <span
        className={cn(
          "text-[11px] font-medium uppercase tracking-[0.1em]",
          emphasis ? "text-primary-foreground/70" : "text-muted-foreground",
        )}
      >
        {label}
      </span>
      <span
        className={cn(
          "font-semibold tracking-tight tabular-nums",
          emphasis ? "text-[30px] leading-9" : "text-[20px] leading-7",
        )}
      >
        {value}
      </span>
      <div className="flex items-center gap-2">
        {delta !== undefined ? <Delta value={delta} /> : null}
        {hint ? (
          <span
            className={cn(
              "text-[11px]",
              emphasis ? "text-primary-foreground/70" : "text-muted-foreground",
            )}
          >
            {hint}
          </span>
        ) : null}
      </div>
    </Card>
  );
}

export type BreakdownItem = {
  key: string;
  visitors: number;
  revenueMinor: number;
  rpvMinor: number;
  conversionRate: number;
};

export function BreakdownList({
  rows,
  currency,
  emptyLabel = "No data in this period",
  onExplain,
}: {
  rows: BreakdownItem[];
  currency: string;
  emptyLabel?: string;
  /** When provided, each row gets a "Why?" trace affordance for the returned target. */
  onExplain?: (key: string) => { dimension: "source" | "campaign" | "landing"; key: string };
}) {
  if (rows.length === 0) {
    return <p className="px-1 py-6 text-center text-sm text-muted-foreground">{emptyLabel}</p>;
  }
  const max = Math.max(...rows.map((r) => r.revenueMinor), 1);
  return (
    <div className="overflow-hidden rounded-2xl border border-hairline bg-surface">
      {rows.map((row, i) => {
        const value = row.revenueMinor;
        const widthPct = (value / max) * 100;
        const variant = value > 3 ? "active" : value >= 1 ? "medium" : "inactive";

        const label = row.key;
        const supporting = `${formatCount(row.visitors)} visitors · ${formatMoney(row.rpvMinor, currency)} RPV · ${formatPct(row.conversionRate)} CVR`;
        const primaryValue = formatMoney(row.revenueMinor, currency, { compact: true });

        return (
          <div
            key={row.key}
            className={cn(
              "relative px-4 py-3",
              i > 0 && "border-t border-hairline",
              variant === "inactive" && "bg-breakdown-inactive",
            )}
          >
            <div
              className={cn(
                "absolute inset-y-0 left-0",
                variant === "active" && "bg-breakdown-active",
                variant === "medium" && "bg-breakdown-medium",
              )}
              style={{ width: `${widthPct}%` }}
              aria-hidden
            />

            {/* Base text layer: dark text on white/gray backgrounds. */}
            <div className="relative flex items-center justify-between gap-3 text-breakdown-medium-foreground">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">{label}</p>
                <p className="text-[11px] tabular-nums text-muted-foreground">{supporting}</p>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <p className="text-sm font-semibold tabular-nums">{primaryValue}</p>
                {onExplain ? (
                  <ExplainButton
                    target={{ kind: "dimension", ...onExplain(row.key) }}
                    label={`Explain revenue attributed to ${row.key}`}
                  />
                ) : null}
              </div>
            </div>

            {/* Inverted text layer clipped to the active bar so labels stay legible. */}
            {variant === "active" && widthPct > 0 && (
              <div
                className="pointer-events-none absolute inset-y-0 left-0 z-10 overflow-hidden text-breakdown-active-foreground"
                style={{ width: `${widthPct}%` }}
                aria-hidden
              >
                <div
                  className="flex items-center justify-between gap-3 px-4 py-3"
                  style={{ width: `${100 / widthPct * 100}%` }}
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{label}</p>
                    <p className="text-[11px] tabular-nums text-breakdown-active-foreground/70">
                      {supporting}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <p className="text-sm font-semibold tabular-nums">{primaryValue}</p>
                    {onExplain ? (
                      <ExplainButton
                        target={{ kind: "dimension", ...onExplain(row.key) }}
                        label={`Explain revenue attributed to ${row.key}`}
                      />
                    ) : null}
                  </div>
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

export function Loading({ rows = 3 }: { rows?: number }) {
  return (
    <div className="space-y-3">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="h-20 animate-pulse rounded-2xl bg-muted" />
      ))}
    </div>
  );
}
