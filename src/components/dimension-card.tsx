import { Maximize2, Minimize2 } from "lucide-react";
import { useState } from "react";

import { BreakdownList, type BreakdownItem } from "@/components/data-bits";
import { BREAKDOWN_MEASURES, type BreakdownMeasure } from "@/lib/dashboard-metrics";
import { cn } from "@/lib/utils";

/** How many rows a card shows before it is expanded. */
const COLLAPSED_ROWS = 5;

/**
 * One dimension of the breakdown -- sources, campaigns, countries and so on.
 *
 * Each card carries its own measure tabs, which is where the complexity is
 * put away: the same six cards answer "which source earned most" and "which
 * source converts best" without a settings screen or a global toggle, and the
 * choice is local, so comparing revenue by country against visitors by device
 * is just two clicks in two different cards.
 *
 * Expanding gives one card the full grid width and the rest of its rows. Only
 * the row count and the span change -- the card does not become a different
 * component in a modal, so nothing has to be learned twice.
 */
export function DimensionCard({
  title,
  rows,
  currency,
  expanded,
  onToggleExpand,
  onExplain,
}: {
  title: string;
  rows: BreakdownItem[];
  currency: string;
  expanded: boolean;
  onToggleExpand: () => void;
  onExplain?: (key: string) => { dimension: "source" | "campaign" | "landing"; key: string };
}) {
  const [measure, setMeasure] = useState<BreakdownMeasure>("revenue");
  const visible = expanded ? rows : rows.slice(0, COLLAPSED_ROWS);
  const hidden = rows.length - visible.length;

  return (
    <section
      className={cn(
        "flex flex-col rounded-2xl border border-hairline bg-surface",
        expanded && "lg:col-span-3",
      )}
    >
      <header className="flex items-center justify-between gap-2 px-4 pt-3">
        <h3 className="text-[13px] font-semibold tracking-tight">{title}</h3>
        <button
          onClick={onToggleExpand}
          aria-expanded={expanded}
          aria-label={expanded ? `Collapse ${title}` : `Expand ${title}`}
          className="flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          {expanded ? <Minimize2 className="size-3.5" /> : <Maximize2 className="size-3.5" />}
        </button>
      </header>

      <div role="tablist" aria-label={`Measure for ${title}`} className="flex gap-1 px-3 py-2">
        {BREAKDOWN_MEASURES.map((m) => (
          <button
            key={m.id}
            role="tab"
            aria-selected={measure === m.id}
            onClick={() => setMeasure(m.id)}
            className={cn(
              "rounded-md px-2 py-1 text-[11px] font-medium transition-colors",
              measure === m.id
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:bg-muted",
            )}
          >
            {m.label}
          </button>
        ))}
      </div>

      <div className="px-3 pb-3">
        <BreakdownList
          rows={visible}
          currency={currency}
          measure={measure}
          {...(onExplain ? { onExplain } : {})}
        />
        {hidden > 0 ? (
          <button
            onClick={onToggleExpand}
            className="mt-2 w-full rounded-md py-1.5 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            {hidden} more
          </button>
        ) : null}
      </div>
    </section>
  );
}
