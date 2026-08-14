import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";

import { AppShell } from "@/components/app-shell";
import { AttributionNote } from "@/components/attribution";
import { Card, Loading } from "@/components/data-bits";
import { pageTitle } from "@/lib/brand";
import { getJourneys } from "@/lib/analytics.functions";
import { formatMoney } from "@/lib/metrics";
import { scopeKey, useScope } from "@/lib/scope";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/journeys")({
  head: () => ({
    meta: [
      { title: pageTitle("Journeys") },
      {
        name: "description",
        content: "Chronological visitor journeys from first touch to purchase.",
      },
      { property: "og:title", content: pageTitle("Journeys") },
      { property: "og:description", content: "See the exact path each buyer took." },
    ],
  }),
  component: JourneysPage,
});

function JourneysPage() {
  const scope = useScope();
  const fetchJourneys = useServerFn(getJourneys);
  const [onlyBuyers, setOnlyBuyers] = useState(true);
  const [open, setOpen] = useState<string | null>(null);

  const { data, isPending } = useQuery({
    queryKey: ["journeys", ...scopeKey(scope), onlyBuyers],
    queryFn: () =>
      fetchJourneys({
        data: {
          siteIds: scope.siteIds,
          from: scope.from,
          to: scope.to,
          model: scope.model,
          onlyBuyers,
        },
      }),
    enabled: scope.siteIds.length > 0,
    staleTime: 30_000,
  });

  return (
    <AppShell title="Journeys" subtitle="First touch to purchase, in order" showAttribution>
      <AttributionNote className="mb-4" />
      <div className="mb-3 flex gap-1.5">
        {[
          { id: true, label: "Buyers" },
          { id: false, label: "Everyone" },
        ].map((option) => (
          <button
            key={String(option.id)}
            onClick={() => setOnlyBuyers(option.id)}
            className={cn(
              "rounded-full border px-3 py-1.5 text-xs font-medium",
              onlyBuyers === option.id
                ? "border-primary bg-primary text-primary-foreground"
                : "border-hairline bg-surface text-muted-foreground",
            )}
          >
            {option.label}
          </button>
        ))}
      </div>

      {isPending ? (
        <Loading rows={4} />
      ) : !data || data.length === 0 ? (
        <p className="px-1 py-10 text-center text-sm text-muted-foreground">
          No journeys in this period.
        </p>
      ) : (
        <div className="space-y-3">
          {data.map((journey) => {
            const expanded = open === journey.visitorId;
            return (
              <Card key={journey.visitorId} className="p-0">
                <button
                  className="flex w-full items-center justify-between gap-3 p-4 text-left"
                  onClick={() => setOpen(expanded ? null : journey.visitorId)}
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold">
                      {journey.customer ?? `Visitor ${journey.anonId.slice(0, 8)}`}
                    </p>
                    <p className="truncate text-[11px] text-muted-foreground">
                      {journey.firstSource ?? "direct"} → {journey.lastSource ?? "direct"} ·{" "}
                      {journey.events.length} steps
                    </p>
                  </div>
                  <span
                    className={cn(
                      "shrink-0 text-sm font-semibold tabular-nums",
                      journey.revenueMinor > 0 ? "text-positive" : "text-muted-foreground",
                    )}
                  >
                    {journey.revenueMinor > 0
                      ? formatMoney(journey.revenueMinor, journey.currency)
                      : "—"}
                  </span>
                </button>

                {expanded ? (
                  <ol className="border-t border-hairline px-4 py-3">
                    {journey.events.map((event, i) => (
                      <li key={`${event.at}-${i}`} className="relative flex gap-3 pb-4 last:pb-0">
                        <div className="flex flex-col items-center">
                          <span
                            className={cn(
                              "mt-1 size-2 rounded-full",
                              event.kind === "purchase" ? "bg-positive" : "bg-hairline",
                            )}
                          />
                          {i < journey.events.length - 1 ? (
                            <span className="w-px flex-1 bg-hairline" />
                          ) : null}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm">{event.label}</p>
                          <p className="text-[11px] text-muted-foreground">
                            {new Date(event.at).toLocaleString()}
                            {event.amountMinor !== undefined
                              ? ` · ${formatMoney(event.amountMinor, event.currency ?? "USD")}`
                              : ""}
                          </p>
                        </div>
                      </li>
                    ))}
                  </ol>
                ) : null}
              </Card>
            );
          })}
        </div>
      )}
    </AppShell>
  );
}
