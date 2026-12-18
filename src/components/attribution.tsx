import { Info } from "lucide-react";

import { ATTRIBUTION_EXPLAINERS, ATTRIBUTION_LABELS, type AttributionModel } from "@/lib/metrics";
import { useScope } from "@/lib/scope";
import { cn } from "@/lib/utils";

const MODELS: AttributionModel[] = ["first_touch", "last_non_direct"];

/** What each model means when the numbers come from Google Analytics. */
const GA_EXPLAINERS: Record<AttributionModel, string> = {
  first_touch:
    "From Google Analytics: revenue is credited to the source that first brought each user to the site (GA's first user source).",
  last_non_direct:
    "From Google Analytics: revenue is credited to each session's source. GA already gives a direct visit the source of the user's last non-direct click.",
};

/** Compact segmented toggle used in the app header. */
export function AttributionChip() {
  const scope = useScope();
  return (
    <div className="flex shrink-0 items-center rounded-full border border-hairline bg-surface p-0.5">
      {MODELS.map((model) => (
        <button
          key={model}
          onClick={() => scope.setModel(model)}
          className={cn(
            "rounded-full px-2.5 py-1 text-xs font-medium transition-colors",
            scope.model === model ? "bg-primary text-primary-foreground" : "text-muted-foreground",
          )}
        >
          {model === "first_touch" ? "First touch" : "Last non-direct"}
        </button>
      ))}
    </div>
  );
}

/**
 * Inline model switch + short explanation. Rendered anywhere revenue is
 * attributed to a source, so the number is never ambiguous.
 */
export function AttributionNote({ className }: { className?: string }) {
  const scope = useScope();
  return (
    <div className={cn("rounded-2xl border border-hairline bg-surface p-3", className)}>
      <div className="flex items-center justify-between gap-3">
        <p className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-[0.1em] text-muted-foreground">
          <Info className="size-3.5" /> Attribution
        </p>
        <div className="flex items-center rounded-full border border-hairline p-0.5">
          {MODELS.map((model) => (
            <button
              key={model}
              onClick={() => scope.setModel(model)}
              className={cn(
                "rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors",
                scope.model === model
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground",
              )}
            >
              {ATTRIBUTION_LABELS[model]}
            </button>
          ))}
        </div>
      </div>
      <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
        {scope.activeSites.some((site) => site.gaPropertyId)
          ? GA_EXPLAINERS[scope.model]
          : ATTRIBUTION_EXPLAINERS[scope.model]}
      </p>
    </div>
  );
}
