import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";

import { AppShell } from "@/components/app-shell";
import { Card } from "@/components/data-bits";
import { LiveView } from "@/components/live-view";
import { PortfolioView } from "@/components/portfolio-view";
import { ShareButton } from "@/components/share-sheet";
import { StatsOverview } from "@/components/stats-overview";
import { pageTitle } from "@/lib/brand";
import { useScope } from "@/lib/scope";
import { cn } from "@/lib/utils";

type StatsSearch = { scope?: "portfolio" | "site" | undefined; add?: true | undefined };

export const Route = createFileRoute("/_authenticated/stats")({
  validateSearch: (search: Record<string, unknown>): StatsSearch => ({
    scope: search["scope"] === "portfolio" ? "portfolio" : undefined,
    add: search["add"] === true || search["add"] === "true" ? true : undefined,
  }),
  head: () => ({
    meta: [
      { title: pageTitle("Stats — portfolio, visitors and live traffic") },
      {
        name: "description",
        content:
          "Rank and compare every website in your portfolio, then drill into visitors, pages, referrers and realtime activity for a single site.",
      },
      { property: "og:title", content: pageTitle("Stats — portfolio and website analytics") },
      {
        property: "og:description",
        content: "Portfolio ranking, comparison charts and per-site analytics.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: StatsPage,
});

type Tab = "portfolio" | "overview" | "live";

function StatsPage() {
  const scope = useScope();
  const search = Route.useSearch();
  const [tab, setTab] = useState<Tab>(
    search.scope === "portfolio" || search.add ? "portfolio" : "overview",
  );

  // Deep links from the workspace menu land on Portfolio even when the route
  // is already mounted.
  useEffect(() => {
    if (search.scope === "portfolio" || search.add) setTab("portfolio");
  }, [search.scope, search.add]);

  const isPortfolio = tab === "portfolio";

  return (
    <AppShell
      title="Stats"
      subtitle={
        isPortfolio
          ? `${scope.workspace.sites.length} website${scope.workspace.sites.length === 1 ? "" : "s"}`
          : (scope.activeSite?.name ?? "Select a website")
      }
      showScope={!isPortfolio}
      showPeriodNav={tab === "overview"}
    >
      <div
        className="mb-3 flex items-center rounded-full border border-hairline bg-surface p-0.5"
        role="group"
        aria-label="Stats scope"
      >
        {(
          [
            { id: "portfolio", label: "Portfolio" },
            { id: "overview", label: "Overview" },
            { id: "live", label: "Live" },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            aria-pressed={tab === t.id}
            className={cn(
              "min-h-11 flex-1 rounded-full text-xs font-medium transition-colors",
              tab === t.id ? "bg-primary text-primary-foreground" : "text-muted-foreground",
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      {!isPortfolio && scope.siteId ? (
        <div className="mb-3 flex justify-end">
          <ShareButton />
        </div>
      ) : null}

      {isPortfolio ? (
        <PortfolioView onOpenSite={() => setTab("overview")} openAdd={search.add ?? false} />
      ) : !scope.siteId ? (
        <Card>
          <p className="text-sm text-muted-foreground">
            Choose a website from the selector above, or open one from Portfolio.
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
