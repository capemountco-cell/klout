import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ArrowDown, ArrowUp, Check, Link2, Share2, Trash2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { Card, SectionTitle } from "@/components/data-bits";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import {
  SHARE_EXPIRIES,
  SHARE_METRICS,
  SHARE_RANGES,
  metricLabel,
  rangeLabel,
  sanitizeMetrics,
  type ShareExpiryId,
  type ShareMetric,
  type ShareRangeId,
} from "@/lib/share-metrics";
import {
  createShareLink,
  deleteShareLink,
  listShareLinks,
  regenerateShareToken,
  setShareRevoked,
  updateShareLink,
} from "@/lib/shares.functions";
import { useScope } from "@/lib/scope";
import { cn } from "@/lib/utils";

function shareUrl(token: string) {
  const origin = typeof window === "undefined" ? "" : window.location.origin;
  return `${origin}/share/${token}`;
}

async function deliver(url: string, title: string) {
  const nav = typeof navigator === "undefined" ? null : navigator;
  if (nav && typeof nav.share === "function") {
    try {
      await nav.share({ title, url });
      return;
    } catch {
      /* fall through to clipboard */
    }
  }
  try {
    await nav?.clipboard?.writeText(url);
    toast.success("Link copied to clipboard");
  } catch {
    toast.message(url);
  }
}

function Chip({
  active,
  children,
  onClick,
}: {
  active: boolean;
  children: React.ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "min-h-9 shrink-0 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors",
        active
          ? "border-primary bg-primary text-primary-foreground"
          : "border-hairline bg-surface text-muted-foreground",
      )}
    >
      {children}
    </button>
  );
}

type Config = {
  siteId: string;
  title: string;
  rangeId: ShareRangeId;
  metrics: ShareMetric[];
  expiry: ShareExpiryId;
  customExpiresAt: string;
};

function expiresAtFor(config: Config): string | null {
  if (config.expiry === "never") return null;
  if (config.expiry === "custom") {
    return config.customExpiresAt ? new Date(config.customExpiresAt).toISOString() : null;
  }
  const hours = SHARE_EXPIRIES.find((e) => e.id === config.expiry)?.hours ?? 24;
  return new Date(Date.now() + hours * 3_600_000).toISOString();
}

function ConfigForm({
  config,
  setConfig,
  sites,
}: {
  config: Config;
  setConfig: (next: Config) => void;
  sites: { id: string; name: string }[];
}) {
  const toggle = (id: ShareMetric) => {
    const has = config.metrics.includes(id);
    const next = has ? config.metrics.filter((m) => m !== id) : [...config.metrics, id];
    setConfig({ ...config, metrics: sanitizeMetrics(next) });
  };
  const move = (id: ShareMetric, dir: -1 | 1) => {
    const i = config.metrics.indexOf(id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= config.metrics.length) return;
    const next = [...config.metrics];
    const a = next[i]!;
    next[i] = next[j]!;
    next[j] = a;
    setConfig({ ...config, metrics: next });
  };

  return (
    <div className="space-y-4">
      <label className="block">
        <span className="text-[11px] font-medium uppercase tracking-[0.1em] text-muted-foreground">
          Dashboard title
        </span>
        <input
          value={config.title}
          onChange={(e) => setConfig({ ...config, title: e.target.value })}
          placeholder="Optional"
          className="mt-1 min-h-11 w-full rounded-xl border border-hairline bg-surface px-3 text-sm"
        />
      </label>

      {sites.length > 1 ? (
        <div>
          <span className="text-[11px] font-medium uppercase tracking-[0.1em] text-muted-foreground">
            Website
          </span>
          <div className="mt-1 flex flex-wrap gap-1.5">
            {sites.map((s) => (
              <Chip
                key={s.id}
                active={config.siteId === s.id}
                onClick={() => setConfig({ ...config, siteId: s.id })}
              >
                {s.name}
              </Chip>
            ))}
          </div>
        </div>
      ) : null}

      <div>
        <span className="text-[11px] font-medium uppercase tracking-[0.1em] text-muted-foreground">
          Date range
        </span>
        <div className="mt-1 flex flex-wrap gap-1.5">
          {SHARE_RANGES.map((r) => (
            <Chip
              key={r.id}
              active={config.rangeId === r.id}
              onClick={() => setConfig({ ...config, rangeId: r.id })}
            >
              {r.label}
            </Chip>
          ))}
        </div>
      </div>

      <div>
        <span className="text-[11px] font-medium uppercase tracking-[0.1em] text-muted-foreground">
          Statistics
        </span>
        <ul className="mt-1 divide-y divide-hairline rounded-xl border border-hairline">
          {[
            ...config.metrics.map((id) => ({ id, on: true })),
            ...SHARE_METRICS.filter((m) => !config.metrics.includes(m.id)).map((m) => ({
              id: m.id as ShareMetric,
              on: false,
            })),
          ].map(({ id, on }) => (
            <li key={id} className="flex items-center gap-2 px-3 py-2">
              <button
                type="button"
                onClick={() => toggle(id)}
                aria-pressed={on}
                className="flex flex-1 items-center gap-2 text-left text-sm"
              >
                <span
                  className={cn(
                    "flex size-5 items-center justify-center rounded-md border",
                    on ? "border-primary bg-primary text-primary-foreground" : "border-hairline",
                  )}
                  aria-hidden
                >
                  {on ? <Check className="size-3.5" /> : null}
                </span>
                {metricLabel(id)}
              </button>
              {on ? (
                <>
                  <button
                    type="button"
                    aria-label={`Move ${metricLabel(id)} up`}
                    onClick={() => move(id, -1)}
                    className="min-h-9 min-w-9 rounded-lg text-muted-foreground"
                  >
                    <ArrowUp className="mx-auto size-4" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Move ${metricLabel(id)} down`}
                    onClick={() => move(id, 1)}
                    className="min-h-9 min-w-9 rounded-lg text-muted-foreground"
                  >
                    <ArrowDown className="mx-auto size-4" />
                  </button>
                </>
              ) : null}
            </li>
          ))}
        </ul>
      </div>

      <div>
        <span className="text-[11px] font-medium uppercase tracking-[0.1em] text-muted-foreground">
          Link duration
        </span>
        <div className="mt-1 flex flex-wrap gap-1.5">
          {SHARE_EXPIRIES.map((e) => (
            <Chip
              key={e.id}
              active={config.expiry === e.id}
              onClick={() => setConfig({ ...config, expiry: e.id })}
            >
              {e.label}
            </Chip>
          ))}
        </div>
        {config.expiry === "custom" ? (
          <input
            type="datetime-local"
            value={config.customExpiresAt}
            onChange={(e) => setConfig({ ...config, customExpiresAt: e.target.value })}
            className="mt-2 min-h-11 w-full rounded-xl border border-hairline bg-surface px-3 text-sm"
          />
        ) : null}
      </div>
    </div>
  );
}

export function ShareButton({ className }: { className?: string }) {
  const scope = useScope();
  const [open, setOpen] = useState(false);
  const create = useServerFn(createShareLink);
  const queryClient = useQueryClient();

  const sites = useMemo(
    () => scope.workspace.sites.map((s) => ({ id: s.id, name: s.name })),
    [scope.workspace.sites],
  );

  const [config, setConfig] = useState<Config>({
    siteId: scope.activeSite?.id ?? sites[0]?.id ?? "",
    title: "",
    rangeId: "30d",
    metrics: ["visitors"],
    expiry: "7d",
    customExpiresAt: "",
  });

  useEffect(() => {
    if (open && scope.activeSite?.id) {
      setConfig((c) => (c.siteId ? c : { ...c, siteId: scope.activeSite!.id }));
    }
  }, [open, scope.activeSite?.id]);

  const mutation = useMutation({
    mutationFn: async () =>
      create({
        data: {
          siteId: config.siteId,
          title: config.title.trim() || null,
          rangeKind: "relative" as const,
          rangeId: config.rangeId,
          from: null,
          to: null,
          metrics: config.metrics,
          expiresAt: expiresAtFor(config),
        },
      }),
    onSuccess: async (res) => {
      setOpen(false);
      await queryClient.invalidateQueries({ queryKey: ["share-links"] });
      await deliver(shareUrl(res.token), config.title.trim() || "Shared dashboard");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  if (!scope.activeSite) return null;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Share this dashboard"
        className={cn(
          "flex min-h-9 items-center gap-1.5 rounded-full border border-hairline bg-surface px-3 text-xs font-medium",
          className,
        )}
      >
        <Share2 className="size-3.5" aria-hidden />
        Share
      </button>

      <Drawer open={open} onOpenChange={setOpen}>
        <DrawerContent className="max-h-[90dvh]">
          <DrawerHeader className="text-left">
            <DrawerTitle>Share dashboard</DrawerTitle>
            <DrawerDescription>
              Recipients see only the statistics you pick. No account needed.
            </DrawerDescription>
          </DrawerHeader>
          <div className="overflow-y-auto px-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
            <ConfigForm config={config} setConfig={setConfig} sites={sites} />
            <button
              type="button"
              disabled={mutation.isPending || !config.siteId}
              onClick={() => mutation.mutate()}
              className="mt-5 min-h-12 w-full rounded-2xl bg-primary text-sm font-semibold text-primary-foreground disabled:opacity-60"
            >
              {mutation.isPending ? "Creating…" : "Create & share link"}
            </button>
          </div>
        </DrawerContent>
      </Drawer>
    </>
  );
}

type LinkRow = {
  id: string;
  site_id: string;
  title: string | null;
  range_kind: string;
  range_id: string;
  from_at: string | null;
  to_at: string | null;
  metrics: string[];
  expires_at: string | null;
  revoked_at: string | null;
  access_count: number;
  last_accessed_at: string | null;
  created_at: string;
  sites?: { name: string | null; domain: string | null } | null;
};

function linkStatus(row: LinkRow): "active" | "expired" | "revoked" {
  if (row.revoked_at) return "revoked";
  if (row.expires_at && new Date(row.expires_at).getTime() <= Date.now()) return "expired";
  return "active";
}

export function SharedLinks() {
  const scope = useScope();
  const queryClient = useQueryClient();
  const list = useServerFn(listShareLinks);
  const update = useServerFn(updateShareLink);
  const revoke = useServerFn(setShareRevoked);
  const remove = useServerFn(deleteShareLink);
  const regenerate = useServerFn(regenerateShareToken);
  const [editing, setEditing] = useState<LinkRow | null>(null);
  const [config, setConfig] = useState<Config | null>(null);

  const sites = useMemo(
    () => scope.workspace.sites.map((s) => ({ id: s.id, name: s.name })),
    [scope.workspace.sites],
  );

  const { data, isPending } = useQuery({
    queryKey: ["share-links"],
    queryFn: () => list({ data: undefined }) as Promise<LinkRow[]>,
    staleTime: 15_000,
  });

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["share-links"] });

  const openEdit = (row: LinkRow) => {
    setEditing(row);
    setConfig({
      siteId: row.site_id,
      title: row.title ?? "",
      rangeId: (row.range_id as ShareRangeId) ?? "30d",
      metrics: sanitizeMetrics(row.metrics ?? []),
      expiry: row.expires_at ? "custom" : "never",
      customExpiresAt: row.expires_at
        ? new Date(row.expires_at).toISOString().slice(0, 16)
        : "",
    });
  };

  const save = useMutation({
    mutationFn: async () => {
      if (!editing || !config) return;
      await update({
        data: {
          id: editing.id,
          siteId: config.siteId,
          title: config.title.trim() || null,
          rangeKind: "relative" as const,
          rangeId: config.rangeId,
          metrics: config.metrics,
          expiresAt: expiresAtFor(config),
        },
      });
    },
    onSuccess: async () => {
      setEditing(null);
      await refresh();
      toast.success("Shared dashboard updated");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <>
      <SectionTitle hint="read-only links">Shared links</SectionTitle>
      {isPending ? (
        <Card>
          <p className="text-sm text-muted-foreground">Loading…</p>
        </Card>
      ) : !data?.length ? (
        <Card>
          <p className="text-sm text-muted-foreground">
            No shared links yet. Use Share on a Revenue or Stats screen to create one.
          </p>
        </Card>
      ) : (
        <ul className="space-y-2">
          {data.map((row) => {
            const status = linkStatus(row);
            return (
              <li key={row.id}>
                <Card className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold">
                        {row.title?.trim() || "Shared dashboard"}
                      </p>
                      <p className="truncate text-[11px] text-muted-foreground">
                        {row.sites?.name || row.sites?.domain || "Website"} ·{" "}
                        {rangeLabel(row.range_kind, row.range_id, row.from_at, row.to_at)}
                      </p>
                    </div>
                    <span
                      className={cn(
                        "shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide",
                        status === "active"
                          ? "border-primary text-primary"
                          : "border-hairline text-muted-foreground",
                      )}
                    >
                      {status}
                    </span>
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    {row.access_count ?? 0} views
                    {row.last_accessed_at
                      ? ` · last opened ${new Date(row.last_accessed_at).toLocaleString()}`
                      : " · never opened"}
                    {row.expires_at
                      ? ` · expires ${new Date(row.expires_at).toLocaleString()}`
                      : " · never expires"}
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    <Chip
                      active={false}
                      onClick={async () => {
                        const { token } = await regenerate({ data: { id: row.id } });
                        await deliver(shareUrl(token), row.title || "Shared dashboard");
                        await refresh();
                      }}
                    >
                      <span className="flex items-center gap-1">
                        <Link2 className="size-3.5" aria-hidden /> New link
                      </span>
                    </Chip>
                    <Chip active={false} onClick={() => openEdit(row)}>
                      Edit
                    </Chip>
                    <Chip
                      active={false}
                      onClick={async () => {
                        await revoke({ data: { id: row.id, revoked: status !== "revoked" } });
                        await refresh();
                      }}
                    >
                      {status === "revoked" ? "Restore" : "Revoke"}
                    </Chip>
                    <Chip
                      active={false}
                      onClick={async () => {
                        await remove({ data: { id: row.id } });
                        await refresh();
                      }}
                    >
                      <span className="flex items-center gap-1">
                        <Trash2 className="size-3.5" aria-hidden /> Delete
                      </span>
                    </Chip>
                  </div>
                </Card>
              </li>
            );
          })}
        </ul>
      )}

      <Drawer open={!!editing} onOpenChange={(v) => !v && setEditing(null)}>
        <DrawerContent className="max-h-[90dvh]">
          <DrawerHeader className="text-left">
            <DrawerTitle>Edit shared dashboard</DrawerTitle>
            <DrawerDescription>The link URL stays the same.</DrawerDescription>
          </DrawerHeader>
          <div className="overflow-y-auto px-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
            {config ? (
              <ConfigForm config={config} setConfig={setConfig} sites={sites} />
            ) : null}
            <button
              type="button"
              disabled={save.isPending}
              onClick={() => save.mutate()}
              className="mt-5 min-h-12 w-full rounded-2xl bg-primary text-sm font-semibold text-primary-foreground disabled:opacity-60"
            >
              {save.isPending ? "Saving…" : "Save changes"}
            </button>
          </div>
        </DrawerContent>
      </Drawer>
    </>
  );
}
