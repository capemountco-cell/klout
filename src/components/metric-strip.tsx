import { Delta } from "@/components/data-bits";
import {
  formatMetric,
  type MetricDescriptor,
  type MetricId,
  type MetricSummary,
} from "@/lib/dashboard-metrics";
import { cn } from "@/lib/utils";

/**
 * The metrics that head the dashboard, and the control that picks which one
 * the chart draws.
 *
 * Every cell is a button rather than a label with a chart hidden behind a
 * dropdown: the six numbers are the thing people came for, and choosing which
 * to plot should cost one click on the number itself. The selected cell is
 * marked by surface and weight rather than by colour, so the accent stays
 * available for the series it controls.
 */
export function MetricStrip({
  metrics,
  summary,
  deltas,
  selected,
  onSelect,
}: {
  metrics: readonly MetricDescriptor[];
  summary: MetricSummary;
  deltas?: Partial<Record<string, number | null>>;
  selected: MetricId;
  onSelect: (id: MetricId) => void;
}) {
  return (
    <div
      role="tablist"
      aria-label="Choose the metric to chart"
      className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-hairline bg-hairline sm:grid-cols-3 lg:grid-cols-6"
    >
      {metrics.map((m) => {
        const active = m.id === selected;
        // A metric with no per-bucket series cannot drive the chart, so it is
        // rendered as a plain figure rather than a control that does nothing.
        const chartable = m.series !== null;
        const delta = m.deltaKey ? deltas?.[m.deltaKey] : undefined;
        const hint = m.hint?.(summary) ?? null;

        return (
          <Cell
            key={m.id}
            chartable={chartable}
            active={active}
            onSelect={() => onSelect(m.id)}
            className={cn(
              "group relative flex min-h-[92px] flex-col justify-center gap-1 px-4 py-3 text-left transition-colors",
              active ? "bg-surface" : "bg-muted",
              chartable && !active && "hover:bg-surface/60",
            )}
          >
            {/* The selected metric is the one the chart is drawing, so it is
                the one place the accent earns its keep in this strip. */}
            <span
              aria-hidden
              className={cn(
                "absolute inset-x-0 top-0 h-0.5 transition-opacity",
                active ? "bg-positive opacity-100" : "opacity-0",
              )}
            />
            <span
              className={cn(
                "text-[11px] font-medium uppercase tracking-[0.1em]",
                active ? "text-foreground" : "text-muted-foreground",
              )}
            >
              {m.label}
            </span>
            <span className="text-[22px] font-semibold leading-7 tracking-tight tabular-nums">
              {formatMetric(m.value(summary), m.format, summary.currency, { compact: true })}
            </span>
            <span className="flex min-h-4 items-center gap-2">
              {delta !== undefined ? <Delta value={delta ?? null} /> : null}
              {hint ? <span className="text-[11px] text-muted-foreground">{hint}</span> : null}
            </span>
          </Cell>
        );
      })}
    </div>
  );
}

/**
 * One cell of the strip.
 *
 * Chartable metrics are tabs -- clicking the number is how you choose what the
 * chart draws. A metric with no per-bucket series is the same cell without the
 * affordance, so the strip never offers a control that cannot do anything.
 */
function Cell({
  chartable,
  active,
  onSelect,
  className,
  children,
}: {
  chartable: boolean;
  active: boolean;
  onSelect: () => void;
  className: string;
  children: React.ReactNode;
}) {
  if (!chartable) {
    return (
      <div className={className} title="No daily series for this metric — period total only">
        {children}
      </div>
    );
  }
  return (
    <button role="tab" aria-selected={active} onClick={onSelect} className={className}>
      {children}
    </button>
  );
}
