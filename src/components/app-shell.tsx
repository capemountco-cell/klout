import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  BarChart3,
  ChevronLeft,
  ChevronRight,
  Lightbulb,
  Route as RouteIcon,
  Settings,
  LayoutGrid,
  LogOut,
} from "lucide-react";
import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { AttributionChip } from "@/components/attribution";
import { SiteSelector } from "@/components/site-selector";
import { brand } from "@/lib/brand";
import { RANGES, useScope } from "@/lib/scope";
import { cn } from "@/lib/utils";

/** Exactly three product areas. Funnels live in Insights, Live lives in Stats. */
const NAV = [
  { to: "/dashboard", label: "Revenue", icon: BarChart3 },
  { to: "/insights", label: "Insights", icon: Lightbulb },
  { to: "/stats", label: "Stats", icon: Activity },
] as const;

export function AppShell({
  title,
  subtitle,
  children,
  showScope = true,
  showAttribution = false,
  showPeriodNav = false,
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
  showScope?: boolean;
  showAttribution?: boolean;
  showPeriodNav?: boolean;
}) {
  const scope = useScope();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const pathname = useRouterState({ select: (s) => s.location.pathname });

  async function switchWorkspace() {
    await queryClient.cancelQueries();
    queryClient.clear();
    navigate({ to: "/auth" });
  }

  return (
    <div className="min-h-dvh overflow-x-hidden bg-background pb-[calc(4.75rem+env(safe-area-inset-bottom))]">
      <header className="sticky top-0 z-30 border-b border-hairline bg-background/85 backdrop-blur-xl">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 pt-[calc(0.75rem+env(safe-area-inset-top))] pb-3">
          <div className="min-w-0">
            <p className="truncate text-[11px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
              {brand.name}
              {scope.workspace.isDemo ? " · demo data" : ""}
            </p>
            <h1 className="truncate text-[22px] font-semibold leading-tight tracking-tight">
              {title}
            </h1>
            {subtitle ? (
              <p className="truncate text-xs text-muted-foreground">{subtitle}</p>
            ) : null}
          </div>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="icon" className="size-11 shrink-0 rounded-full">
                <span className="text-sm font-semibold">{brand.mark}</span>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52">
              <DropdownMenuLabel className="truncate">
                {scope.workspace.realWorkspaceName ?? scope.workspace.workspaceName}
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => navigate({ to: "/stats", search: { scope: "portfolio" } })}>
                <LayoutGrid className="size-4" /> Manage sites
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => navigate({ to: "/journeys" })}>
                <RouteIcon className="size-4" /> Journeys
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => navigate({ to: "/onboarding" })}>
                Setup guide
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => navigate({ to: "/settings" })}>
                <Settings className="size-4" /> Settings
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => void switchWorkspace()}>
                <LogOut className="size-4" /> Restore another workspace
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        {showScope ? (
          <div className="mx-auto flex max-w-3xl items-center gap-2 overflow-x-auto px-4 pb-3 no-scrollbar">
            <SiteSelector />

            <div className="flex shrink-0 items-center rounded-full border border-hairline bg-surface p-0.5">
              {RANGES.map((r) => (
                <button
                  key={r.id}
                  onClick={() => scope.setRange(r.id)}
                  className={cn(
                    "min-h-9 rounded-full px-2.5 py-1 text-xs font-medium transition-colors",
                    scope.range === r.id
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground",
                  )}
                >
                  {r.label}
                </button>
              ))}
            </div>

            {showPeriodNav ? (
              <div className="flex shrink-0 items-center rounded-full border border-hairline bg-surface">
                <button
                  onClick={() => scope.shiftPeriod(1)}
                  className="flex size-9 items-center justify-center"
                  aria-label="Previous period"
                >
                  <ChevronLeft className="size-4" />
                </button>
                <button
                  onClick={() => scope.shiftPeriod(-1)}
                  disabled={scope.periodOffset === 0}
                  className="flex size-9 items-center justify-center disabled:opacity-30"
                  aria-label="Next period"
                >
                  <ChevronRight className="size-4" />
                </button>
              </div>
            ) : null}

            {showAttribution ? <AttributionChip /> : null}
          </div>
        ) : null}
      </header>

      <main className="mx-auto w-full max-w-3xl px-4 py-4">{children}</main>

      <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-hairline bg-background/90 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl">
        <div className="mx-auto flex max-w-3xl items-stretch px-2">
          {NAV.map((item) => {
            const active = pathname.startsWith(item.to);
            const Icon = item.icon;
            return (
              <Link
                key={item.to}
                to={item.to}
                className={cn(
                  "flex min-h-11 flex-1 flex-col items-center justify-center gap-1 py-2.5 text-[10px] font-medium transition-colors",
                  active ? "text-foreground" : "text-muted-foreground",
                )}
              >
                <Icon className={cn("size-5", active && "text-positive")} />
                {item.label}
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
