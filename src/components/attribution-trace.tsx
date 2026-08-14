import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ChevronLeft, ChevronRight, HelpCircle } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import { explainAttribution } from "@/lib/attribution.functions";
import { ATTRIBUTION_EXPLAINERS, formatCount, formatMoney } from "@/lib/metrics";
import { useScope } from "@/lib/scope";
import { cn } from "@/lib/utils";

export type TraceTarget =
  | { kind: "total" }
  | { kind: "dimension"; dimension: "source" | "campaign" | "landing"; key: string };

/** Small affordance placed next to any attributed revenue number. */
export function ExplainButton({
  target,
  label,
  className,
}: {
  target: TraceTarget;
  label?: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen(true);
        }}
        className={cn(
          "inline-flex min-h-9 items-center gap-1 rounded-full px-2 text-[11px] font-medium text-muted-foreground",
          className,
        )}
        aria-label={label ?? "Explain how this number is attributed"}
      >
        <HelpCircle className="size-3.5" aria-hidden />
        Why?
      </button>
      <AttributionTrace open={open} onOpenChange={setOpen} target={target} />
    </>
  );
}

export function AttributionTrace({
  open,
  onOpenChange,
  target,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  target: TraceTarget;
}) {
  const scope = useScope();
  const explain = useServerFn(explainAttribution);
  const [page, setPage] = useState(1);

  const trace = useQuery({
    queryKey: [
      "attribution-trace",
      scope.siteIds.join(","),
      scope.from,
      scope.to,
      scope.model,
      JSON.stringify(target),
      page,
    ],
    queryFn: () =>
      explain({
        data: {
          siteIds: scope.siteIds,
          from: scope.from,
          to: scope.to,
          model: scope.model,
          target,
          page,
        },
      }),
    enabled: open && scope.siteIds.length > 0,
    staleTime: 30_000,
  });

  const data = trace.data;

  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerContent>
        <DrawerHeader className="text-left">
          <DrawerTitle>Attribution trace</DrawerTitle>
          <DrawerDescription>
            {data
              ? data.explanation
              : "Showing exactly which touchpoints earned credit for this number."}
          </DrawerDescription>
        </DrawerHeader>

        <div className="max-h-[72vh] space-y-3 overflow-y-auto px-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
          {!data ? (
            <p className="py-8 text-center text-sm text-muted-foreground">Building the trace…</p>
          ) : (
            <>
              <div className="rounded-xl bg-muted p-3 text-[11px] leading-relaxed text-muted-foreground">
                <p className="font-medium text-foreground">{data.modelLabel}</p>
                <p>{ATTRIBUTION_EXPLAINERS[data.model]}</p>
                <p className="mt-1">
                  Lookback {data.lookbackDays} days · rules {data.rulesVersion} · computed{" "}
                  {new Date(data.computedAt).toLocaleString()}
                </p>
                {data.ignoredDirectTouches > 0 ? (
                  <p className="mt-1">
                    {formatCount(data.ignoredDirectTouches)} direct touch
                    {data.ignoredDirectTouches === 1 ? " was" : "es were"} ignored on this page
                    because an eligible non-direct touch existed.
                  </p>
                ) : null}
                {data.mixedCurrency ? (
                  <p className="mt-1">
                    Multiple currencies are present; only {data.currency} is included so amounts are
                    never blended.
                  </p>
                ) : null}
              </div>

              {data.unattributedCount > 0 ? (
                <div className="rounded-xl border border-hairline p-3">
                  <p className="text-xs font-semibold">
                    {formatCount(data.unattributedCount)} unattributed order
                    {data.unattributedCount === 1 ? "" : "s"} ·{" "}
                    {formatMoney(data.unattributedRevenueMinor, data.currency, { compact: true })}
                  </p>
                  <ul className="mt-1 space-y-1">
                    {data.unattributed.map((u, i) => (
                      <li key={i} className="text-[11px] text-muted-foreground">
                        {formatMoney(u.amountMinor, u.currency)} ·{" "}
                        {new Date(u.occurredAt).toLocaleDateString()} — {u.reason}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {data.purchases.length === 0 ? (
                <p className="py-6 text-center text-sm text-muted-foreground">
                  No purchases in this period matched this selection.
                </p>
              ) : (
                data.purchases.map((purchase) => (
                  <div key={purchase.id} className="rounded-xl border border-hairline p-3">
                    <div className="flex items-baseline justify-between gap-3">
                      <p className="text-sm font-semibold tabular-nums">
                        {formatMoney(purchase.amountMinor, purchase.currency)}
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        {new Date(purchase.occurredAt).toLocaleString()}
                      </p>
                    </div>
                    <p className="mt-0.5 text-[11px] text-muted-foreground">
                      Credited to <span className="font-medium">{purchase.creditedTo}</span>
                    </p>
                    <ol className="mt-2 space-y-1.5">
                      {purchase.touchpoints.map((t) => (
                        <li
                          key={`${purchase.id}-${t.order}`}
                          className={cn(
                            "rounded-lg border px-2.5 py-1.5",
                            t.credited
                              ? "border-positive bg-positive-soft"
                              : "border-hairline opacity-70",
                          )}
                        >
                          <div className="flex items-baseline justify-between gap-2">
                            <p className="truncate text-xs font-medium">
                              {t.order}. {t.source}
                              {t.medium ? ` / ${t.medium}` : ""}
                              {t.campaign && t.campaign !== "(none)" ? ` · ${t.campaign}` : ""}
                            </p>
                            <span className="shrink-0 text-[10px] font-semibold uppercase tracking-wide">
                              {t.credited ? "Credited" : t.ignored ? "Ignored" : t.kind}
                            </span>
                          </div>
                          <p className="text-[10px] text-muted-foreground">
                            {t.kind === "first" ? "First touch" : "Latest touch"}
                            {t.at ? ` · ${new Date(t.at).toLocaleString()}` : ""}
                            {t.landingPath ? ` · ${t.landingPath}` : ""}
                          </p>
                          {t.ignoredReason ? (
                            <p className="mt-0.5 text-[10px] text-muted-foreground">
                              {t.ignoredReason}
                            </p>
                          ) : null}
                        </li>
                      ))}
                    </ol>
                  </div>
                ))
              )}

              {data.totalPages > 1 ? (
                <div className="flex items-center justify-between gap-3">
                  <Button
                    variant="outline"
                    className="h-11"
                    disabled={data.page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                  >
                    <ChevronLeft className="size-4" /> Previous
                  </Button>
                  <span className="text-[11px] text-muted-foreground">
                    Page {data.page} of {data.totalPages}
                  </span>
                  <Button
                    variant="outline"
                    className="h-11"
                    disabled={data.page >= data.totalPages}
                    onClick={() => setPage((p) => p + 1)}
                  >
                    Next <ChevronRight className="size-4" />
                  </Button>
                </div>
              ) : null}
            </>
          )}
        </div>
      </DrawerContent>
    </Drawer>
  );
}
