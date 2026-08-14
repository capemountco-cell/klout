import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  BarChart3,
  Check,
  ChevronDown,
  Lightbulb,
  Route as RouteIcon,
  Settings,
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
import { supabase } from "@/integrations/supabase/client";
import { brand } from "@/lib/brand";
import { ATTRIBUTION_LABELS } from "@/lib/metrics";
import { RANGES, useScope } from "@/lib/scope";
import { cn } from "@/lib/utils";

const NAV = [
  { to: "/dashboard", label: "Revenue", icon: BarChart3 },
  { to: "/insights", label: "Insights", icon: Lightbulb },
  { to: "/live", label: "Live", icon: Activity },
  { to: "/journeys", label: "Journeys", icon: RouteIcon },
  { to: "/settings", label: "Settings", icon: Settings },
] as const;

export function AppShell({
  title,
  subtitle,
  children,
  showScope = true,
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
  showScope?: boolean;
}) {
  const scope = useScope();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const pathname = useRouterState({ select: (s) => s.location.pathname });

  async function signOut() {
    await queryClient.cancelQueries();
    queryClient.clear();
    await supabase.auth.signOut();
    navigate({ to: "/auth", replace: true });
  }

  const activeName =
    scope.activeSites.length === 1
      ? (scope.activeSites[0]?.name ?? "Select a site")
      : `${scope.activeSites.length} sites`;

  return (
    <div className="min-h-dvh bg-background pb-[calc(4.75rem+env(safe-area-inset-bottom))]">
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
              <Button variant="outline" size="icon" className="size-9 shrink-0 rounded-full">
                <span className="text-sm font-semibold">{brand.mark}</span>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52">
              <DropdownMenuLabel className="truncate">
                {scope.workspace.realWorkspaceName ?? scope.workspace.workspaceName}
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => navigate({ to: "/settings" })}>
                Settings
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => void signOut()}>
                <LogOut className="size-4" /> Sign out
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        {showScope ? (
          <div className="mx-auto flex max-w-3xl items-center gap-2 overflow-x-auto px-4 pb-3 no-scrollbar">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-hairline bg-surface px-3 py-1.5 text-xs font-medium">
                  {activeName}
                  <ChevronDown className="size-3.5 text-muted-foreground" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-64">
                <DropdownMenuLabel>Sites</DropdownMenuLabel>
                {scope.workspace.sites.map((site) => {
                  const selected = scope.siteIds.includes(site.id);
                  return (
                    <DropdownMenuItem
                      key={site.id}
                      onSelect={(e) => {
                        e.preventDefault();
                        scope.setSiteIds(
                          selected
                            ? scope.siteIds.filter((id) => id !== site.id)
                            : [...scope.siteIds, site.id],
                        );
                      }}
                    >
                      <span className="flex-1 truncate">{site.name}</span>
                      {selected ? <Check className="size-4" /> : null}
                    </DropdownMenuItem>
                  );
                })}
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onSelect={() => scope.setSiteIds(scope.workspace.sites.map((s) => s.id))}
                >
                  Select all sites
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>

            <div className="flex shrink-0 items-center rounded-full border border-hairline bg-surface p-0.5">
              {RANGES.map((r) => (
                <button
                  key={r.id}
                  onClick={() => scope.setRange(r.id)}
                  className={cn(
                    "rounded-full px-2.5 py-1 text-xs font-medium transition-colors",
                    scope.range === r.id
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground",
                  )}
                >
                  {r.label}
                </button>
              ))}
            </div>

            <button
              onClick={() =>
                scope.setModel(
                  scope.model === "first_touch" ? "last_non_direct" : "first_touch",
                )
              }
              className="shrink-0 rounded-full border border-hairline bg-surface px-3 py-1.5 text-xs font-medium"
            >
              {ATTRIBUTION_LABELS[scope.model]}
            </button>
          </div>
        ) : null}
      </header>

      <main className="mx-auto w-full max-w-3xl px-4 py-4">{children}</main>

      <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-hairline bg-background/90 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl">
        <div className="mx-auto flex max-w-3xl items-stretch justify-between px-2">
          {NAV.map((item) => {
            const active = pathname.startsWith(item.to);
            const Icon = item.icon;
            return (
              <Link
                key={item.to}
                to={item.to}
                className={cn(
                  "flex flex-1 flex-col items-center gap-1 py-2.5 text-[10px] font-medium transition-colors",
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
