import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  Bookmark,
  BookmarkCheck,
  Copy,
  GitCompare,
  Pencil,
  Plus,
  Search,
  Tag as TagIcon,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { AttributionNote } from "@/components/attribution";
import { Card, SectionTitle } from "@/components/data-bits";
import { PortfolioCard, PortfolioCardSkeleton } from "@/components/portfolio-card";
import { PortfolioCompare } from "@/components/portfolio-compare";
import { Button } from "@/components/ui/button";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { brand } from "@/lib/brand";
import { ATTRIBUTION_LABELS, deltaPct } from "@/lib/metrics";
import {
  currentValue,
  emptyTotals,
  metricDef,
  metricValue,
  PORTFOLIO_METRICS,
  splitWindows,
  type MetricId,
} from "@/lib/portfolio-metrics";
import {
  configEquals,
  DEFAULT_VIEW_CONFIG,
  parseViewConfig,
  rangeLabel,
  resolveRange,
  scopeLabel,
  SORTS,
  type ComparisonMode,
  type PortfolioViewConfig,
  type SortId,
  type ViewRange,
} from "@/lib/portfolio-views";
import {
  deletePortfolioView,
  listPortfolioViews,
  savePortfolioView,
} from "@/lib/portfolio-views.functions";
import { getPortfolio } from "@/lib/portfolio.functions";
import type { PortfolioSite } from "@/lib/portfolio.server";
import { useScope } from "@/lib/scope";
import { classifySite, rankPortfolio, trackerHealth, type SiteStats } from "@/lib/site-state";
import { useVisibleSites } from "@/lib/use-visible-sites";
import { cn } from "@/lib/utils";
import { createSite, deleteTag, updateSite, upsertTag } from "@/lib/workspace.functions";

const TAG_COLORS = ["#16a34a", "#2563eb", "#db2777", "#ea580c", "#7c3aed", "#0891b2"];

const HEALTH_ORDER = { disconnected: 0, not_installed: 1, collecting: 2, healthy: 3 } as const;

function toStats(siteId: string, row: PortfolioSite | undefined): SiteStats {
  const windows = row ? splitWindows(row.series) : null;
  return {
    siteId,
    current: windows?.current ?? emptyTotals(),
    previous: windows?.previous ?? emptyTotals(),
    liveVisitors: row?.liveVisitors ?? 0,
    expectedLive: row?.expectedLive ?? 0,
    events30: row?.events30 ?? 0,
    lastEventAt: row?.lastEventAt ?? null,
  };
}

export function PortfolioView({
  onOpenSite,
  openAdd = false,
}: { onOpenSite?: (siteId: string) => void; openAdd?: boolean } = {}) {
  const scope = useScope();
  const queryClient = useQueryClient();
  const fetchPortfolio = useServerFn(getPortfolio);
  const create = useServerFn(createSite);
  const update = useServerFn(updateSite);
  const tagUpsert = useServerFn(upsertTag);
  const tagDelete = useServerFn(deleteTag);

  const [query, setQuery] = useState("");
  const [activeTags, setActiveTags] = useState<string[]>([]);
  const [metric, setMetric] = useState<MetricId>("visitors");
  const [sort, setSort] = useState<SortId>("metric");
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [comparing, setComparing] = useState(false);
  const [addOpen, setAddOpen] = useState(openAdd);
  useEffect(() => {
    if (openAdd) setAddOpen(true);
  }, [openAdd]);
  const [tagSheet, setTagSheet] = useState(false);
  const [settingsFor, setSettingsFor] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [domain, setDomain] = useState("");
  const [tagName, setTagName] = useState("");
  const [created, setCreated] = useState<{ publicKey: string; secret: string } | null>(null);
  const [viewName, setViewName] = useState("");
  const [viewSheet, setViewSheet] = useState(false);
  const [activeViewId, setActiveViewId] = useState<string | null>(null);
  const [editingViewId, setEditingViewId] = useState<string | null>(null);
  const [range, setRange] = useState<ViewRange>(DEFAULT_VIEW_CONFIG.range);
  const [comparison, setComparison] = useState<ComparisonMode>(DEFAULT_VIEW_CONFIG.comparison);

  /** Views belong to the user's own workspace, even while demo data is shown. */
  const viewsWorkspaceId = scope.workspace.realWorkspaceId ?? scope.workspace.workspaceId;
  const listViews = useServerFn(listPortfolioViews);
  const persistView = useServerFn(savePortfolioView);
  const removeView = useServerFn(deletePortfolioView);
  const { visibleIds, tabActive, register, prune } = useVisibleSites();

  const readOnly = scope.workspace.isDemo;
  const origin = typeof window === "undefined" ? "" : window.location.origin;
  const allSiteIds = useMemo(() => scope.workspace.sites.map((s) => s.id), [scope.workspace.sites]);

  /** One batched request for the whole portfolio — never one per website. */
  const portfolio = useQuery({
    queryKey: ["portfolio", allSiteIds],
    enabled: allSiteIds.length > 0,
    refetchInterval: tabActive ? 120_000 : false,
    queryFn: () => fetchPortfolio({ data: { siteIds: allSiteIds } }),
  });

  /**
   * Realtime layer: one batched refresh for the cards currently on screen.
   * It pauses in a background tab and is torn down whenever the visible set
   * changes (filters, saved views, route changes), so nothing leaks.
   */
  const liveIds = useMemo(() => [...visibleIds].sort(), [visibleIds]);
  const live = useQuery({
    queryKey: ["portfolio-live", liveIds.join(",")],
    enabled: liveIds.length > 0 && tabActive,
    refetchInterval: tabActive ? 15_000 : false,
    queryFn: () => fetchPortfolio({ data: { siteIds: liveIds } }),
  });

  const rowsBySite = useMemo(() => {
    const map = new Map<string, PortfolioSite>();
    for (const row of portfolio.data ?? []) map.set(row.siteId, row);
    // Only affected cards change: fresher rows replace their own entry.
    for (const row of live.data ?? []) map.set(row.siteId, row);
    return map;
  }, [portfolio.data, live.data]);

  const views = useQuery({
    queryKey: ["portfolio-views", viewsWorkspaceId],
    queryFn: () => listViews({ data: { workspaceId: viewsWorkspaceId } }),
  });

  const currentConfig = useMemo<PortfolioViewConfig>(
    () => ({
      scope: selected.length
        ? { kind: "sites", siteIds: selected }
        : activeTags.length
          ? { kind: "tags", tagIds: activeTags }
          : { kind: "all" },
      metric,
      range,
      comparison,
      sort,
      model: scope.model,
    }),
    [selected, activeTags, metric, range, comparison, sort, scope.model],
  );

  const activeView = (views.data ?? []).find((v) => v.id === activeViewId) ?? null;
  const viewDirty = activeView ? !configEquals(activeView.config, currentConfig) : false;

  function applyView(view: { id: string; config: PortfolioViewConfig }) {
    const c = view.config;
    setMetric(c.metric);
    setSort(c.sort);
    setRange(c.range);
    setComparison(c.comparison);
    scope.setModel(c.model);
    if (c.scope.kind === "tags") {
      setActiveTags(c.scope.tagIds);
      setSelected([]);
      setSelecting(false);
    } else if (c.scope.kind === "sites") {
      setActiveTags([]);
      setSelected(c.scope.siteIds.filter((id) => allSiteIds.includes(id)));
      setSelecting(true);
    } else {
      setActiveTags([]);
      setSelected([]);
      setSelecting(false);
    }
    setActiveViewId(view.id);
  }

  const saveView = useMutation({
    mutationFn: (input: { id?: string; name: string }) =>
      persistView({
        data: {
          ...(input.id ? { id: input.id } : {}),
          workspaceId: viewsWorkspaceId,
          name: input.name,
          config: parseViewConfig(currentConfig) as unknown as Record<string, unknown>,
        },
      }),
    onSuccess: (view) => {
      setActiveViewId(view.id);
      setViewName("");
      setEditingViewId(null);
      void queryClient.invalidateQueries({ queryKey: ["portfolio-views"] });
      toast.success("View saved");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const renameView = useMutation({
    mutationFn: (input: { id?: string; name: string; config: PortfolioViewConfig }) =>
      persistView({
        data: {
          ...(input.id ? { id: input.id } : {}),
          workspaceId: viewsWorkspaceId,
          name: input.name,
          config: parseViewConfig(input.config) as unknown as Record<string, unknown>,
        },
      }),
    onSuccess: () => {
      setEditingViewId(null);
      setViewName("");
      void queryClient.invalidateQueries({ queryKey: ["portfolio-views"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const dropView = useMutation({
    mutationFn: (id: string) => removeView({ data: { id } }),
    onSuccess: (_r, id) => {
      if (activeViewId === id) setActiveViewId(null);
      void queryClient.invalidateQueries({ queryKey: ["portfolio-views"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  /** Ranking group = the whole portfolio, or the selected tag group. */
  const rankGroup = useMemo(
    () =>
      scope.workspace.sites.filter(
        (site) => activeTags.length === 0 || activeTags.every((id) => site.tagIds.includes(id)),
      ),
    [scope.workspace.sites, activeTags],
  );

  const statsById = useMemo(() => {
    const map = new Map<string, SiteStats>();
    for (const site of scope.workspace.sites) map.set(site.id, toStats(site.id, rowsBySite.get(site.id)));
    return map;
  }, [scope.workspace.sites, rowsBySite]);

  const ranking = useMemo(
    () => rankPortfolio(rankGroup.map((s) => statsById.get(s.id)!), metric),
    [rankGroup, statsById, metric],
  );

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = rankGroup.filter(
      (site) =>
        !q || site.name.toLowerCase().includes(q) || (site.domain ?? "").toLowerCase().includes(q),
    );
    const value = (id: string) => metricValue(statsById.get(id)!.current, metric);
    /**
     * Growth compares the period with its equivalent previous period. A zero
     * previous period is never rendered as infinite growth — those sites sort
     * as "New activity" (just under the best measurable growth) and the card
     * shows that wording instead of a percentage.
     */
    const NEW_ACTIVITY = Number.MAX_SAFE_INTEGER;
    const growth = (id: string) => {
      const s = statsById.get(id)!;
      const cur = metricValue(s.current, metric);
      const prev = metricValue(s.previous, metric);
      if (prev <= 0) return cur > 0 ? NEW_ACTIVITY : -Infinity;
      return deltaPct(cur, prev) ?? -Infinity;
    };
    const current = (id: string) => {
      const row = rowsBySite.get(id);
      return row ? currentValue(row, metric, row.currency).value : 0;
    };
    /** Stable secondary sort so tied cards never jump between refreshes. */
    const tiebreak = (a: (typeof list)[number], b: (typeof list)[number]) =>
      (a.domain ?? a.name).localeCompare(b.domain ?? b.name) || a.id.localeCompare(b.id);

    const primary = (a: (typeof list)[number], b: (typeof list)[number]) => {
      switch (sort) {
        case "growth":
          return growth(b.id) - growth(a.id);
        case "decline": {
          // "New activity" is growth, not decline: keep it out of the top.
          const ga = growth(a.id) === NEW_ACTIVITY ? Infinity : growth(a.id);
          const gb = growth(b.id) === NEW_ACTIVITY ? Infinity : growth(b.id);
          return ga - gb;
        }
        case "current":
          return current(b.id) - current(a.id);
        case "name":
          return 0;
        case "health": {
          const h = (id: string, hasKey: boolean) =>
            HEALTH_ORDER[trackerHealth(statsById.get(id)!, hasKey)];
          return h(a.id, Boolean(a.publicKey)) - h(b.id, Boolean(b.publicKey));
        }
        case "recent_event":
          return (
            new Date(statsById.get(b.id)!.lastEventAt ?? 0).getTime() -
            new Date(statsById.get(a.id)!.lastEventAt ?? 0).getTime()
          );
        case "recently_added":
          return (
            new Date(rowsBySite.get(b.id)?.createdAt ?? 0).getTime() -
            new Date(rowsBySite.get(a.id)?.createdAt ?? 0).getTime()
          );
        default:
          return metric === "bounce" ? value(a.id) - value(b.id) : value(b.id) - value(a.id);
      }
    };

    // Sorting always runs over the complete filtered portfolio, not the cards
    // that happen to be rendered.
    return [...list].sort((a, b) => primary(a, b) || tiebreak(a, b));
  }, [rankGroup, query, sort, metric, statsById, rowsBySite]);

  // Cards that left the filtered set must also leave the realtime set.
  useEffect(() => {
    prune(visible.map((s) => s.id));
  }, [visible, prune]);

  const settingsSite = scope.workspace.sites.find((s) => s.id === settingsFor) ?? null;
  const selectedSites = scope.workspace.sites.filter((s) => selected.includes(s.id));

  const addSite = useMutation({
    mutationFn: () => create({ data: { name, domain, currency: "USD", timezone: "UTC" } }),
    onSuccess: (result) => {
      setCreated({ publicKey: result.publicKey, secret: result.secret });
      setName("");
      setDomain("");
      void queryClient.invalidateQueries({ queryKey: ["workspace"] });
      toast.success("Website added");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const toggleSiteTag = useMutation({
    mutationFn: (input: { site: (typeof scope.workspace.sites)[number]; tagId: string }) =>
      update({
        data: {
          siteId: input.site.id,
          name: input.site.name,
          domain: input.site.domain ?? "",
          currency: input.site.currency,
          timezone: input.site.timezone,
          allowedHosts: input.site.allowedHosts,
          tagIds: input.site.tagIds.includes(input.tagId)
            ? input.site.tagIds.filter((id) => id !== input.tagId)
            : [...input.site.tagIds, input.tagId],
        },
      }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["workspace"] }),
    onError: (e: Error) => toast.error(e.message),
  });

  const addTag = useMutation({
    mutationFn: () =>
      tagUpsert({
        data: {
          name: tagName,
          color: TAG_COLORS[scope.workspace.tags.length % TAG_COLORS.length]!,
        },
      }),
    onSuccess: () => {
      setTagName("");
      void queryClient.invalidateQueries({ queryKey: ["workspace"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const removeTag = useMutation({
    mutationFn: (id: string) => tagDelete({ data: { id } }),
    onSuccess: () => {
      setActiveTags([]);
      void queryClient.invalidateQueries({ queryKey: ["workspace"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  function copy(text: string) {
    void navigator.clipboard.writeText(text);
    toast.success("Copied");
  }

  function openSite(id: string) {
    scope.setSiteId(id);
    onOpenSite?.(id);
  }

  if (comparing && selectedSites.length > 0) {
    return (
      <PortfolioCompare
        sites={selectedSites.map((s) => ({
          id: s.id,
          name: s.name,
          domain: s.domain,
          currency: s.currency,
        }))}
        metric={metric}
        initialMode={comparison}
        initialRange={range}
        onModeChange={setComparison}
        onRangeChange={setRange}
        onClose={() => setComparing(false)}
      />
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <SectionTitle hint={`${visible.length} of ${scope.workspace.sites.length} shown`}>
          Portfolio
        </SectionTitle>
        <Button
          variant={selecting ? "default" : "outline"}
          className="h-11"
          onClick={() => {
            setSelecting((v) => !v);
            setSelected([]);
          }}
        >
          <GitCompare className="size-4" /> {selecting ? "Cancel" : "Compare"}
        </Button>
      </div>

      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search sites or domains"
          className="h-11 pl-9"
          aria-label="Search sites"
        />
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {scope.workspace.tags.map((tag) => {
          const on = activeTags.includes(tag.id);
          return (
            <button
              key={tag.id}
              onClick={() =>
                setActiveTags((prev) =>
                  on ? prev.filter((id) => id !== tag.id) : [...prev, tag.id],
                )
              }
              aria-pressed={on}
              className={cn(
                "min-h-9 rounded-full border border-hairline px-3 py-1.5 text-xs font-medium",
                on && "border-transparent",
              )}
              style={on ? { backgroundColor: `${tag.color}22`, color: tag.color } : undefined}
            >
              {tag.name}
            </button>
          );
        })}
        <button
          onClick={() => setTagSheet(true)}
          className="inline-flex min-h-9 items-center gap-1 rounded-full border border-dashed border-hairline px-3 py-1.5 text-xs font-medium text-muted-foreground"
        >
          <TagIcon className="size-3.5" /> Manage tags
        </button>
        <button
          onClick={() => {
            setCreated(null);
            setAddOpen(true);
          }}
          className="inline-flex min-h-9 items-center gap-1 rounded-full border border-dashed border-hairline px-3 py-1.5 text-xs font-medium text-muted-foreground"
        >
          <Plus className="size-3.5" /> Add Website
        </button>
      </div>

      <div className="flex gap-2">
        <Select value={metric} onValueChange={(v) => setMetric(v as MetricId)}>
          <SelectTrigger className="h-11 flex-1" aria-label="Portfolio metric">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {PORTFOLIO_METRICS.map((m) => (
              <SelectItem key={m.id} value={m.id}>
                {m.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={sort} onValueChange={(v) => setSort(v as SortId)}>
          <SelectTrigger className="h-11 flex-1" aria-label="Sort websites">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {SORTS.map((s) => (
              <SelectItem key={s.id} value={s.id}>
                {s.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {([7, 30, 90] as const).map((d) => {
          const on = range.kind === "relative" && range.days === d;
          return (
            <button
              key={d}
              onClick={() => setRange({ kind: "relative", days: d })}
              aria-pressed={on}
              className={cn(
                "min-h-9 rounded-full border border-hairline px-3 py-1.5 text-xs font-medium",
                on ? "border-transparent bg-primary text-primary-foreground" : "text-muted-foreground",
              )}
            >
              Last {d} days
            </button>
          );
        })}
        <span className="text-[11px] text-muted-foreground">
          Comparison range · {rangeLabel(range)}
        </span>
      </div>

      {metric === "visitors" || metric === "sessions" ? (
        <p className="text-[11px] text-muted-foreground">
          Portfolio totals are <strong className="font-semibold">summed site visitors</strong>.
          Visitors may appear on more than one selected website.
        </p>
      ) : null}

      {metricDef(metric).revenue ? <AttributionNote /> : null}

      {selecting ? (
        <Card className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium">{selected.length} selected</span>
            <Button
              variant="outline"
              className="h-9"
              onClick={() => setSelected(visible.map((s) => s.id))}
            >
              Select all shown
            </Button>
            {activeTags.length > 0 ? (
              <Button
                variant="outline"
                className="h-9"
                onClick={() => setSelected(rankGroup.map((s) => s.id))}
              >
                Select tag group
              </Button>
            ) : null}
            <Button
              variant="outline"
              className="h-9"
              onClick={() => setSelected(scope.workspace.sites.map((s) => s.id))}
            >
              Entire portfolio
            </Button>
            <Button
              className="h-9"
              disabled={selected.length === 0}
              onClick={() => setComparing(true)}
            >
              Compare {selected.length}
            </Button>
          </div>
        </Card>
      ) : null}

      {/* Saved views: one tap applies the complete stored configuration. */}
      <div className="flex flex-wrap items-center gap-1.5">
        {(views.data ?? []).map((v) => {
          const on = v.id === activeViewId;
          return (
            <span
              key={v.id}
              className={cn(
                "inline-flex items-center gap-1 rounded-full border border-hairline px-2.5 py-1 text-[11px] font-medium",
                on && "border-primary bg-primary/10 text-primary",
              )}
            >
              <button
                onClick={() => applyView(v)}
                aria-pressed={on}
                title={`${scopeLabel(v.config.scope, scope.workspace)} · ${metricDef(v.config.metric).label} · ${rangeLabel(v.config.range)}`}
              >
                {on ? (
                  <BookmarkCheck className="mr-1 inline size-3" aria-hidden />
                ) : (
                  <Bookmark className="mr-1 inline size-3" aria-hidden />
                )}
                {v.name}
                {on && viewDirty ? " ·" : ""}
              </button>
              {on && viewDirty ? (
                <button
                  onClick={() => saveView.mutate({ id: v.id, name: v.name })}
                  className="underline"
                >
                  Resave
                </button>
              ) : null}
            </span>
          );
        })}
        <button
          onClick={() => setViewSheet(true)}
          className="inline-flex min-h-9 items-center gap-1 rounded-full border border-dashed border-hairline px-3 py-1.5 text-xs font-medium text-muted-foreground"
        >
          <Bookmark className="size-3.5" /> Saved views
        </button>
        {activeViewId ? (
          <button
            onClick={() => setActiveViewId(null)}
            className="inline-flex min-h-9 items-center gap-1 rounded-full px-2 py-1.5 text-xs text-muted-foreground"
          >
            <X className="size-3.5" /> Clear view
          </button>
        ) : null}
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        {portfolio.isLoading
          ? Array.from({ length: 4 }).map((_, i) => <PortfolioCardSkeleton key={i} />)
          : null}
        {!portfolio.isLoading && visible.length === 0 ? (
          <Card>
            <p className="text-sm text-muted-foreground">
              No websites match. Clear the search or add a new website.
            </p>
          </Card>
        ) : null}
        {!portfolio.isLoading
          ? visible.map((site) => {
              const stats = statsById.get(site.id)!;
              const row = rowsBySite.get(site.id);
              const state = classifySite({
                stats,
                hasKey: Boolean(site.publicKey),
                metric,
                ranking: ranking.get(site.id),
                siteName: site.name,
              });
              return (
                <PortfolioCard
                  key={site.id}
                  site={site}
                  stats={stats}
                  state={state}
                  series={row?.series.slice(-30) ?? []}
                  metric={metric}
                  current={
                    row
                      ? currentValue(row, metric, site.currency)
                      : { label: "Today", formatted: "—", live: false }
                  }
                  selectable={selecting}
                  selected={selected.includes(site.id)}
                  onOpen={() => openSite(site.id)}
                  onToggleSelect={() =>
                    setSelected((prev) =>
                      prev.includes(site.id)
                        ? prev.filter((id) => id !== site.id)
                        : [...prev, site.id],
                    )
                  }
                  onMenu={() => setSettingsFor(site.id)}
                  cardRef={register(site.id)}
                />
              );
            })
          : null}
      </div>

      {/* Site settings, tags and tracker install details */}
      {/* Saved views: create, rename, resave, duplicate, delete. */}
      <Drawer open={viewSheet} onOpenChange={setViewSheet}>
        <DrawerContent>
          <DrawerHeader className="text-left">
            <DrawerTitle>Saved views</DrawerTitle>
            <DrawerDescription>
              A view stores its configuration only — websites or tag group, metric, range,
              comparison mode, sort and attribution model. Relative ranges stay relative.
            </DrawerDescription>
          </DrawerHeader>
          <div className="space-y-3 px-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
            <Card className="space-y-2">
              <p className="text-xs font-medium">Save current configuration</p>
              <p className="text-[11px] text-muted-foreground">
                {scopeLabel(currentConfig.scope, scope.workspace)} · {metricDef(metric).label} ·{" "}
                {rangeLabel(range)} · {comparison} · {SORTS.find((x) => x.id === sort)?.label} ·{" "}
                {ATTRIBUTION_LABELS[scope.model]}
              </p>
              <div className="flex gap-2">
                <Input
                  value={viewName}
                  onChange={(e) => setViewName(e.target.value)}
                  placeholder="View name (e.g. Client A)"
                  className="h-11"
                  aria-label="View name"
                />
                <Button
                  className="h-11"
                  disabled={!viewName.trim() || saveView.isPending}
                  onClick={() =>
                    saveView.mutate(
                      editingViewId
                        ? { id: editingViewId, name: viewName.trim() }
                        : { name: viewName.trim() },
                    )
                  }
                >
                  {editingViewId ? "Resave" : "Save"}
                </Button>
              </div>
            </Card>

            {(views.data ?? []).length === 0 ? (
              <p className="text-sm text-muted-foreground">No saved views yet.</p>
            ) : null}

            <div className="space-y-2">
              {(views.data ?? []).map((v) => (
                <Card key={v.id} className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold">
                        {v.name}
                        {v.id === activeViewId ? (
                          <span className="ml-1 text-[11px] font-medium text-primary">Active</span>
                        ) : null}
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        {scopeLabel(v.config.scope, scope.workspace)} ·{" "}
                        {metricDef(v.config.metric).label} · {rangeLabel(v.config.range)} ·{" "}
                        {v.config.comparison} ·{" "}
                        {SORTS.find((x) => x.id === v.config.sort)?.label} ·{" "}
                        {ATTRIBUTION_LABELS[v.config.model]}
                      </p>
                    </div>
                    <Button
                      className="h-9"
                      onClick={() => {
                        applyView(v);
                        setViewSheet(false);
                      }}
                    >
                      Apply
                    </Button>
                  </div>
                  {editingViewId === v.id ? (
                    <div className="flex gap-2">
                      <Input
                        value={viewName}
                        onChange={(e) => setViewName(e.target.value)}
                        className="h-10"
                        aria-label={`Rename ${v.name}`}
                      />
                      <Button
                        variant="outline"
                        className="h-10"
                        disabled={!viewName.trim()}
                        onClick={() =>
                          renameView.mutate({
                            id: v.id,
                            name: viewName.trim(),
                            config: v.config,
                          })
                        }
                      >
                        Rename
                      </Button>
                    </div>
                  ) : null}
                  <div className="flex flex-wrap gap-2">
                    <Button
                      variant="outline"
                      className="h-9"
                      onClick={() => {
                        setEditingViewId(editingViewId === v.id ? null : v.id);
                        setViewName(editingViewId === v.id ? "" : v.name);
                      }}
                    >
                      <Pencil className="size-3.5" /> Rename
                    </Button>
                    <Button
                      variant="outline"
                      className="h-9"
                      onClick={() => saveView.mutate({ id: v.id, name: v.name })}
                    >
                      Save current here
                    </Button>
                    <Button
                      variant="outline"
                      className="h-9"
                      onClick={() =>
                        renameView.mutate({
                          name: `${v.name} copy`,
                          config: v.config,
                        })
                      }
                    >
                      <Copy className="size-3.5" /> Duplicate
                    </Button>
                    <Button
                      variant="outline"
                      className="h-9 text-destructive"
                      onClick={() => dropView.mutate(v.id)}
                    >
                      <Trash2 className="size-3.5" /> Delete
                    </Button>
                  </div>
                </Card>
              ))}
            </div>
          </div>
        </DrawerContent>
      </Drawer>

      <Drawer open={Boolean(settingsSite)} onOpenChange={(o) => !o && setSettingsFor(null)}>
        <DrawerContent>
          <DrawerHeader className="text-left">
            <DrawerTitle>{settingsSite?.domain ?? settingsSite?.name}</DrawerTitle>
            <DrawerDescription>Tracker health, install details and tags.</DrawerDescription>
          </DrawerHeader>
          {settingsSite ? (
            <div className="space-y-3 px-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
              <Button
                className="h-11 w-full"
                onClick={() => {
                  openSite(settingsSite.id);
                  setSettingsFor(null);
                }}
              >
                Open analytics
              </Button>

              <div className="rounded-xl border border-hairline p-3 text-xs">
                <p className="font-semibold">Tracker health</p>
                <p className="mt-1 text-muted-foreground">
                  {statsById.get(settingsSite.id)?.lastEventAt
                    ? `Last event ${new Date(statsById.get(settingsSite.id)!.lastEventAt!).toLocaleString()}`
                    : "No events received yet"}
                </p>
                <p className="text-muted-foreground">
                  {statsById.get(settingsSite.id)?.events30 ?? 0} events in the last 30 days ·{" "}
                  {settingsSite.currency}
                </p>
              </div>

              {settingsSite.publicKey ? (
                <div className="space-y-2">
                  <p className="text-xs font-semibold">Install snippet</p>
                  <button
                    className="w-full break-all rounded-xl bg-muted p-3 text-left font-mono text-[11px]"
                    onClick={() =>
                      copy(
                        `<script defer src="${origin}${brand.trackerFile}" data-key="${settingsSite.publicKey}"></script>`,
                      )
                    }
                  >
                    <Copy className="mr-1 inline size-3 text-muted-foreground" />
                    {`<script defer src="${origin}${brand.trackerFile}" data-key="${settingsSite.publicKey}"></script>`}
                  </button>
                </div>
              ) : null}

              <div>
                <p className="mb-1.5 text-xs font-semibold">Tags</p>
                <div className="flex flex-wrap gap-1.5">
                  {scope.workspace.tags.map((tag) => {
                    const on = settingsSite.tagIds.includes(tag.id);
                    return (
                      <button
                        key={tag.id}
                        disabled={readOnly || toggleSiteTag.isPending}
                        onClick={() => toggleSiteTag.mutate({ site: settingsSite, tagId: tag.id })}
                        className="min-h-9 rounded-full border border-hairline px-2.5 py-1 text-[11px] font-medium"
                        style={
                          on
                            ? { borderColor: tag.color, backgroundColor: `${tag.color}1a` }
                            : undefined
                        }
                      >
                        {tag.name}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          ) : null}
        </DrawerContent>
      </Drawer>

      <Drawer open={addOpen} onOpenChange={setAddOpen}>
        <DrawerContent>
          <DrawerHeader className="text-left">
            <DrawerTitle>Add Website</DrawerTitle>
            <DrawerDescription>
              Give it a name and domain — you'll get an install snippet straight away.
            </DrawerDescription>
          </DrawerHeader>
          <div className="space-y-3 px-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
            {created ? (
              <>
                <div>
                  <p className="text-xs font-semibold">Install snippet</p>
                  <button
                    className="mt-1 w-full break-all rounded-xl bg-muted p-3 text-left font-mono text-[11px]"
                    onClick={() =>
                      copy(
                        `<script defer src="${origin}${brand.trackerFile}" data-key="${created.publicKey}"></script>`,
                      )
                    }
                  >
                    {`<script defer src="${origin}${brand.trackerFile}" data-key="${created.publicKey}"></script>`}
                  </button>
                </div>
                <div>
                  <p className="text-xs font-semibold">Server secret (shown once)</p>
                  <button
                    className="mt-1 w-full break-all rounded-xl bg-muted p-3 text-left font-mono text-[11px]"
                    onClick={() => copy(created.secret)}
                  >
                    {created.secret}
                  </button>
                </div>
                <Button className="h-11 w-full" onClick={() => setAddOpen(false)}>
                  Done
                </Button>
              </>
            ) : (
              <>
                <div className="space-y-1.5">
                  <Label htmlFor="new-site-name">Name</Label>
                  <Input
                    id="new-site-name"
                    className="h-11"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Acme Store"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="new-site-domain">Domain</Label>
                  <Input
                    id="new-site-domain"
                    className="h-11"
                    value={domain}
                    onChange={(e) => setDomain(e.target.value)}
                    placeholder="acme.com"
                    inputMode="url"
                  />
                </div>
                <Button
                  className="h-11 w-full"
                  disabled={!name.trim() || addSite.isPending}
                  onClick={() => addSite.mutate()}
                >
                  Add website
                </Button>
              </>
            )}
          </div>
        </DrawerContent>
      </Drawer>

      <Drawer open={tagSheet} onOpenChange={setTagSheet}>
        <DrawerContent>
          <DrawerHeader className="text-left">
            <DrawerTitle>Tags</DrawerTitle>
            <DrawerDescription>Group sites by client, brand or stage.</DrawerDescription>
          </DrawerHeader>
          <div className="space-y-3 px-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
            <div className="flex gap-2">
              <Input
                value={tagName}
                onChange={(e) => setTagName(e.target.value)}
                placeholder="e.g. client work"
                className="h-11"
              />
              <Button
                className="h-11"
                disabled={!tagName.trim() || addTag.isPending}
                onClick={() => addTag.mutate()}
              >
                Add
              </Button>
            </div>
            <div className="divide-y divide-hairline rounded-xl border border-hairline">
              {scope.workspace.tags.length === 0 ? (
                <p className="p-3 text-sm text-muted-foreground">No tags yet.</p>
              ) : (
                scope.workspace.tags.map((tag) => (
                  <div key={tag.id} className="flex items-center gap-3 px-3 py-2.5">
                    <span
                      className="size-2.5 rounded-full"
                      style={{ backgroundColor: tag.color }}
                      aria-hidden
                    />
                    <span className="flex-1 truncate text-sm">{tag.name}</span>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-11"
                      disabled={readOnly || removeTag.isPending}
                      onClick={() => removeTag.mutate(tag.id)}
                      aria-label={`Delete ${tag.name}`}
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  </div>
                ))
              )}
            </div>
          </div>
        </DrawerContent>
      </Drawer>
    </div>
  );
}
