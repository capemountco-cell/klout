import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";

import { AppShell } from "@/components/app-shell";
import { Card } from "@/components/data-bits";
import { LiveView } from "@/components/live-view";
import { StatsOverview } from "@/components/stats-overview";
import { useScope } from "@/lib/scope";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/stats")({
  head: () => ({
    meta: [
      { title: "Website stats — visitors, pages and live traffic" },
      {
        name: "description",
        content:
          "Visitors, visits, pageviews, bounce rate, entry and exit pages, referrers, devices and realtime activity for your website.",
      },
      { property: "og:title", content: "Website stats — visitors, pages and live traffic" },
      {
        property: "og:description",
        content: "Historical and realtime web analytics for your sites.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: StatsPage,
});

function StatsPage() {
  const scope = useScope();
  const [tab, setTab] = useState<"overview" | "live">("overview");

  return (
    <AppShell
      title="Stats"
      subtitle={scope.activeSite?.name ?? "Select a website"}
      showPeriodNav={tab === "overview"}
    >
      <div className="mb-3 flex items-center rounded-full border border-hairline bg-surface p-0.5">
        {(["overview", "live"] as const).map((id) => (
          <button
            key={id}
            onClick={() => setTab(id)}
            className={cn(
              "min-h-11 flex-1 rounded-full text-xs font-medium capitalize transition-colors",
              tab === id ? "bg-primary text-primary-foreground" : "text-muted-foreground",
            )}
          >
            {id}
          </button>
        ))}
      </div>

      {!scope.siteId ? (
        <Card>
          <p className="text-sm text-muted-foreground">
            Choose a website from the selector above to see its analytics.
          </p>
        </Card>
      ) : tab === "overview" ? (
        <StatsOverview />
      ) : (
        <LiveView />
      )}
    </AppShell>
  );
}
