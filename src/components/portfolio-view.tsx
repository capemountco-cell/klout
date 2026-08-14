import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Copy, GitCompare, Plus, Search, Tag as TagIcon, Trash2, X } from "lucide-react";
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
import { deltaPct } from "@/lib/metrics";
import {
  currentValue,
  emptyTotals,
  metricDef,
  metricValue,
  PORTFOLIO_METRICS,
  splitWindows,
  type MetricId,
} from "@/lib/portfolio-metrics";
import { getPortfolio } from "@/lib/portfolio.functions";
import type { PortfolioSite } from "@/lib/portfolio.server";
import { useScope } from "@/lib/scope";
import { classifySite, rankPortfolio, trackerHealth, type SiteStats } from "@/lib/site-state";
import { cn } from "@/lib/utils";
import { createSite, deleteTag, updateSite, upsertTag } from "@/lib/workspace.functions";

const TAG_COLORS = ["#16a34a", "#2563eb", "#db2777", "#ea580c", "#7c3aed", "#0891b2"];

type SortId =
  | "metric"
  | "growth"
  | "decline"
  | "current"
  | "name"
  | "health"
  | "recent_event"
  | "recently_added";

const SORTS: { id: SortId; label: string }[] = [
  { id: "metric", label: "Top by metric" },
  { id: "growth", label: "Fastest growth" },
  { id: "decline", label: "Largest decline" },
  { id: "current", label: "Current value" },
  { id: "name", label: "Name" },
  { id: "health", label: "Tracker health" },
  { id: "recent_event", label: "Most recent event" },
  { id: "recently_added", label: "Recently added" },
];

const HEALTH_ORDER = { disconnected: 0, not_installed: 1, collecting: 2, healthy: 3 } as const;

type SavedView = {
  id: string;
  name: string;
  siteIds: string[];
  metric: MetricId;
  sort: SortId;
  tagIds: string[];
};

const VIEWS_KEY = `${brand.storagePrefix}:portfolio-views`;

function readViews(): SavedView[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = JSON.parse(window.localStorage.getItem(VIEWS_KEY) ?? "[]");
    return Array.isArray(raw) ? (raw as SavedView[]) : [];
  } catch {
    return [];
  }
}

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

export function PortfolioView({ onOpenSite }: { onOpenSite?: (siteId: string) => void } = {}) {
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
  const [addOpen, setAddOpen] = useState(false);
  const [tagSheet, setTagSheet] = useState(false);
  const [settingsFor, setSettingsFor] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [domain, setDomain] = useState("");
  const [tagName, setTagName] = useState("");
  const [created, setCreated] = useState<{ publicKey: string; secret: string } | null>(null);
  const [views, setViews] = useState<SavedView[]>([]);
  const [viewName, setViewName] = useState("");

  useEffect(() => setViews(readViews()), []);

  const readOnly = scope.workspace.isDemo;
  const origin = typeof window === "undefined" ? "" : window.location.origin;
  const allSiteIds = useMemo(() => scope.workspace.sites.map((s) => s.id), [scope.workspace.sites]);

  const portfolio = useQuery({
    queryKey: ["portfolio", allSiteIds],
    enabled: allSiteIds.length > 0,
    refetchInterval: 30_000,
    queryFn: () => fetchPortfolio({ data: { siteIds: allSiteIds } }),
  });

  const rowsBySite = useMemo(() => {
    const map = new Map<string, PortfolioSite>();
    for (const row of portfolio.data ?? []) map.set(row.siteId, row);
    return map;
  }, [portfolio.data]);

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
    const growth = (id: string) => {
      const s = statsById.get(id)!;
      return deltaPct(metricValue(s.current, metric), metricValue(s.previous, metric)) ?? -Infinity;
    };
    const current = (id: string) => {
      const row = rowsBySite.get(id);
      return row ? currentValue(row, metric, "USD").value : 0;
    };
    return [...list].sort((a, b) => {
      switch (sort) {
        case "growth":
          return growth(b.id) - growth(a.id);
        case "decline":
          return growth(a.id) - growth(b.id);
        case "current":
          return current(b.id) - current(a.id);
        case "name":
          return (a.domain ?? a.name).localeCompare(b.domain ?? b.name);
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
          return metricDef(metric).id === "bounce" ? value(a.id) - value(b.id) : value(b.id) - value(a.id);
      }
    });
  }, [rankGroup, query, sort, metric, statsById, rowsBySite]);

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

  function persistViews(next: SavedView[]) {
    setViews(next);
    if (typeof window !== "undefined")
      window.localStorage.setItem(VIEWS_KEY, JSON.stringify(next));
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
          <div className="flex gap-2">
            <Input
              value={viewName}
              onChange={(e) => setViewName(e.target.value)}
              placeholder="Save as view (e.g. Client A)"
              className="h-9"
            />
            <Button
              variant="outline"
              className="h-9"
              disabled={!viewName.trim() || selected.length === 0}
              onClick={() => {
                persistViews([
                  ...views,
                  {
                    id: crypto.randomUUID(),
                    name: viewName.trim(),
                    siteIds: selected,
                    metric,
                    sort,
                    tagIds: activeTags,
                  },
                ]);
                setViewName("");
                toast.success("View saved");
              }}
            >
              Save
            </Button>
          </div>
        </Card>
      ) : null}

      {views.length > 0 ? (
        <div className="flex flex-wrap gap-1.5">
          {views.map((v) => (
            <span
              key={v.id}
              className="inline-flex items-center gap-1 rounded-full border border-hairline px-2.5 py-1 text-[11px] font-medium"
            >
              <button
                onClick={() => {
                  setMetric(v.metric);
                  setSort(v.sort);
                  setActiveTags(v.tagIds);
                  setSelected(v.siteIds);
                  setSelecting(true);
                }}
              >
                {v.name}
              </button>
              <button
                onClick={() => persistViews(views.filter((x) => x.id !== v.id))}
                aria-label={`Delete view ${v.name}`}
                className="text-muted-foreground"
              >
                <X className="size-3" />
              </button>
            </span>
          ))}
        </div>
      ) : null}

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
                />
              );
            })
          : null}
      </div>

      {/* Site settings, tags and tracker install details */}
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
