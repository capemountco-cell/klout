import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Copy, Plus, Search, Tag as TagIcon, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { AppShell } from "@/components/app-shell";
import { Card, SectionTitle } from "@/components/data-bits";
import { SitePerformance } from "@/components/site-performance";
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
import { brand, pageTitle } from "@/lib/brand";
import { getPortfolio } from "@/lib/portfolio.functions";
import type { PortfolioSite } from "@/lib/portfolio.server";
import { useScope } from "@/lib/scope";
import {
  classifySite,
  PORTFOLIO_METRICS,
  rankPortfolio,
  type PortfolioMetric,
  type SiteStats,
} from "@/lib/site-state";
import { cn } from "@/lib/utils";
import { createSite, deleteTag, updateSite, upsertTag } from "@/lib/workspace.functions";


export const Route = createFileRoute("/_authenticated/sites")({
  head: () => ({
    meta: [
      { title: pageTitle("Sites") },
      {
        name: "description",
        content: "Your whole portfolio of websites, searchable and filterable by tag.",
      },
      { property: "og:title", content: pageTitle("Sites") },
      { property: "og:description", content: "Every website you track, in one portfolio view." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: SitesPage,
});

const TAG_COLORS = ["#16a34a", "#2563eb", "#db2777", "#ea580c", "#7c3aed", "#0891b2"];

/** Sites without a loaded row are treated as zero, but never as "inactive"
 * unless their tracker is healthy — classifySite handles that. */
function toStats(siteId: string, row: PortfolioSite | undefined): SiteStats {
  return {
    siteId,
    visitors30: row?.visitors30 ?? 0,
    pageviews30: row?.pageviews30 ?? 0,
    revenueMinor30: row?.revenueMinor30 ?? 0,
    liveVisitors: row?.liveVisitors ?? 0,
    expectedLive: row?.expectedLive ?? 0,
    events30: row?.events30 ?? 0,
    lastEventAt: row?.lastEventAt ?? null,
  };
}

function SitesPage() {
  const scope = useScope();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const create = useServerFn(createSite);
  const update = useServerFn(updateSite);
  const tagUpsert = useServerFn(upsertTag);
  const tagDelete = useServerFn(deleteTag);
  const fetchPortfolio = useServerFn(getPortfolio);

  const [query, setQuery] = useState("");
  const [activeTags, setActiveTags] = useState<string[]>([]);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [tagSheet, setTagSheet] = useState(false);
  const [name, setName] = useState("");
  const [domain, setDomain] = useState("");
  const [tagName, setTagName] = useState("");
  const [created, setCreated] = useState<{ publicKey: string; secret: string } | null>(null);
  const [metric, setMetric] = useState<PortfolioMetric>("visitors");

  const origin = typeof window === "undefined" ? "" : window.location.origin;
  const readOnly = scope.workspace.isDemo;

  const allSiteIds = useMemo(
    () => scope.workspace.sites.map((s) => s.id),
    [scope.workspace.sites],
  );

  const portfolio = useQuery({
    queryKey: ["portfolio", allSiteIds],
    enabled: allSiteIds.length > 0,
    refetchInterval: 30_000,
    queryFn: () => fetchPortfolio({ data: { siteIds: allSiteIds } }),
  });

  const statsBySite = useMemo(() => {
    const map = new Map<string, PortfolioSite>();
    for (const row of portfolio.data ?? []) map.set(row.siteId, row);
    return map;
  }, [portfolio.data]);

  /** The ranking group is the whole portfolio, or the selected tag group. */
  const rankGroup = useMemo(
    () =>
      scope.workspace.sites.filter(
        (site) => activeTags.length === 0 || activeTags.every((id) => site.tagIds.includes(id)),
      ),
    [scope.workspace.sites, activeTags],
  );

  const ranking = useMemo(
    () =>
      rankPortfolio(
        rankGroup.map((site) => toStats(site.id, statsBySite.get(site.id))),
        metric,
      ),
    [rankGroup, statsBySite, metric],
  );

  const sites = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rankGroup.filter(
      (site) =>
        !q ||
        site.name.toLowerCase().includes(q) ||
        (site.domain ?? "").toLowerCase().includes(q),
    );
  }, [rankGroup, query]);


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

  const toggleTag = useMutation({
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

  return (
    <AppShell
      title="Sites"
      subtitle={`${scope.workspace.sites.length} website${scope.workspace.sites.length === 1 ? "" : "s"} in this workspace`}
      showScope={false}
    >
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

      <div className="mt-3 flex flex-wrap items-center gap-1.5">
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
              className={cn(
                "rounded-full border border-hairline px-3 py-1.5 text-xs font-medium",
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
          className="inline-flex items-center gap-1 rounded-full border border-dashed border-hairline px-3 py-1.5 text-xs font-medium text-muted-foreground"
        >
          <TagIcon className="size-3.5" /> Manage tags
        </button>
      </div>

      <div className="mt-4 flex items-center justify-between gap-2">
        <SectionTitle hint={`${sites.length} shown`}>Portfolio</SectionTitle>
      </div>
      <div
        className="mb-3 flex gap-1 rounded-full bg-muted p-1"
        role="group"
        aria-label="Rank portfolio by"
      >
        {PORTFOLIO_METRICS.map((m) => (
          <button
            key={m.id}
            onClick={() => setMetric(m.id)}
            aria-pressed={metric === m.id}
            className={cn(
              "flex-1 rounded-full px-3 py-1.5 text-xs font-medium text-muted-foreground",
              metric === m.id && "bg-surface text-foreground shadow-sm",
            )}
          >
            {m.label}
          </button>
        ))}
      </div>
      <div className="space-y-3">
        {sites.length === 0 ? (
          <Card>
            <p className="text-sm text-muted-foreground">
              No sites match. Clear the search or add a new website.
            </p>
          </Card>
        ) : null}
        {sites.map((site) => {
          const stats = toStats(site.id, statsBySite.get(site.id));
          const state = classifySite({
            stats,
            hasKey: Boolean(site.publicKey),
            metric,
            ranking: ranking.get(site.id),
            siteName: site.name,
          });
          return (
          <Card key={site.id} className={cn("space-y-3", state.state === "inactive" && "bg-surface/70")}>
            <div className="flex items-start justify-between gap-3">
              <button
                className="min-w-0 flex-1 text-left"
                onClick={() => {
                  scope.setSiteIds([site.id]);
                  navigate({ to: "/dashboard" });
                }}
              >
                <p className="truncate text-sm font-semibold">{site.name}</p>
                <p className="truncate text-[11px] text-muted-foreground">
                  {site.domain ?? "no domain"} · {site.currency} ·{" "}
                  {site.lastEventAt
                    ? `last event ${new Date(site.lastEventAt).toLocaleString()}`
                    : "no events yet"}
                </p>
              </button>
            </div>

            <SitePerformance
              state={state}
              stats={stats}
              series={statsBySite.get(site.id)?.series ?? []}
              metric={metric}
              currency={site.currency}
            />


            {site.publicKey ? (
              <button
                className="flex w-full items-start gap-2 rounded-xl bg-muted p-2.5 text-left font-mono text-[10px] leading-relaxed"
                onClick={() =>
                  copy(
                    `<script defer src="${origin}${brand.trackerFile}" data-key="${site.publicKey}"></script>`,
                  )
                }
              >
                <Copy className="mt-0.5 size-3 shrink-0 text-muted-foreground" />
                <span className="break-all">{site.publicKey}</span>
              </button>
            ) : null}

            <div className="flex flex-wrap gap-1.5">
              {scope.workspace.tags.map((tag) => {
                const on = site.tagIds.includes(tag.id);
                return (
                  <button
                    key={tag.id}
                    disabled={readOnly || toggleTag.isPending}
                    onClick={() => toggleTag.mutate({ site, tagId: tag.id })}
                    className="rounded-full border border-hairline px-2.5 py-1 text-[11px] font-medium"
                    style={
                      on ? { borderColor: tag.color, backgroundColor: `${tag.color}1a` } : undefined
                    }
                  >
                    {tag.name}
                  </button>
                );
              })}
            </div>
          </Card>
          );
        })}
      </div>

      <Button
        className="fixed bottom-[calc(5.25rem+env(safe-area-inset-bottom))] right-4 z-40 h-12 rounded-full pl-4 pr-5 shadow-lg"
        onClick={() => {
          setCreated(null);
          setSheetOpen(true);
        }}
      >
        <Plus className="size-4" /> Add Website
      </Button>

      <Drawer open={sheetOpen} onOpenChange={setSheetOpen}>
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
                <Button className="h-11 w-full" onClick={() => setSheetOpen(false)}>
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
                disabled={!tagName.trim() || addTag.isPending || readOnly}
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
                      className="size-8"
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
    </AppShell>
  );
}
