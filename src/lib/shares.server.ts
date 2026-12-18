/**
 * Server-only logic for read-only shared dashboards.
 *
 * Tokens are high-entropy random strings; only their SHA-256 hash is stored.
 * Public reads are validated (token, expiry, revocation) server-side and only
 * the explicitly selected aggregate statistics are returned.
 */
import { sha256Hex } from "./ingest.server";
import { sanitizeMetrics, SHARE_RANGES, type ShareMetric } from "./share-metrics";

export type ShareRow = {
  id: string;
  workspace_id: string;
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
  updated_at: string;
};

export function generateShareToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function hashShareToken(token: string): Promise<string> {
  return sha256Hex(token);
}

export function resolveWindow(row: ShareRow): { from: string; to: string } {
  if (row.range_kind === "fixed" && row.from_at && row.to_at) {
    return { from: row.from_at, to: row.to_at };
  }
  const days = SHARE_RANGES.find((r) => r.id === row.range_id)?.days ?? 30;
  const to = new Date();
  const from = new Date(to.getTime() - days * 86_400_000);
  return { from: from.toISOString(), to: to.toISOString() };
}

export type SharePayload = {
  status: "ok";
  title: string;
  siteLabel: string;
  rangeKind: string;
  rangeId: string;
  from: string;
  to: string;
  expiresAt: string | null;
  updatedAt: string;
  currency: string;
  metrics: ShareMetric[];
  values: Partial<Record<ShareMetric, number>>;
  trend: { bucket: string; value: number }[];
};

export type ShareResult = SharePayload | { status: "unavailable" };

export async function loadSharedDashboard(token: string): Promise<ShareResult> {
  if (!token || token.length < 20 || token.length > 200) return { status: "unavailable" };
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const tokenHash = await hashShareToken(token);

  const { data } = await supabaseAdmin
    .from("shared_dashboards")
    .select(
      "id, workspace_id, site_id, title, range_kind, range_id, from_at, to_at, metrics, expires_at, revoked_at, access_count, last_accessed_at, created_at, updated_at",
    )
    .eq("token_hash", tokenHash)
    .maybeSingle();

  const row = data as ShareRow | null;
  if (!row) return { status: "unavailable" };
  if (row.revoked_at) return { status: "unavailable" };
  if (row.expires_at && new Date(row.expires_at).getTime() <= Date.now()) {
    return { status: "unavailable" };
  }

  const metrics = sanitizeMetrics(row.metrics ?? []);
  const { from, to } = resolveWindow(row);

  type ShareSite = {
    name: string;
    domain: string | null;
    currency: string;
    timezone?: string;
    created_at?: string;
    ga_property_id?: string | null;
  };
  const withGa = await supabaseAdmin
    .from("sites")
    .select("name, domain, currency, timezone, created_at, ga_property_id")
    .eq("id", row.site_id)
    .maybeSingle();
  const site: ShareSite | null = withGa.error
    ? ((
        await supabaseAdmin
          .from("sites")
          .select("name, domain, currency")
          .eq("id", row.site_id)
          .maybeSingle()
      ).data as ShareSite | null)
    : (withGa.data as ShareSite | null);

  const a = await import("./analytics.server");
  const scope = {
    siteIds: [row.site_id],
    from,
    to,
    model: "last_non_direct" as const,
  };
  const needsRevenue = metrics.some((m) =>
    ["revenue", "purchases", "conversion_rate", "rpv", "trend"].includes(m),
  );
  const needsSessions = metrics.some((m) =>
    ["visitors", "views", "conversion_rate", "rpv", "trend"].includes(m),
  );

  let summary: Awaited<ReturnType<typeof a.summarize>>;
  let live = 0;
  let trend: { bucket: string; value: number }[] = [];

  if (site?.ga_property_id) {
    // Google Analytics site: read through the workspace's own Google grant.
    const g = await import("./ga4-reports.server");
    const ga = await import("./ga4.server");
    const gaSite = {
      siteId: row.site_id,
      propertyId: site.ga_property_id,
      timezone: site.timezone || "UTC",
      currency: site.currency || "USD",
      createdAt: site.created_at ?? null,
    };
    try {
      const run = await ga.runnerForWorkspace(row.workspace_id);
      const [revenue, liveSnapshot] = await Promise.all([
        g.gaRevenue(run, [gaSite], scope),
        metrics.includes("live_visitors") ? g.gaLive(run, [gaSite]) : Promise.resolve(null),
      ]);
      summary = revenue.summary;
      live = liveSnapshot?.activeVisitors ?? 0;
      trend = metrics.includes("trend")
        ? revenue.series.map((p) => ({ bucket: p.bucket, value: p.visitors }))
        : [];
    } catch {
      summary = g.emptyRevenue(gaSite.currency, []).summary;
    }
  } else {
    const [purchases, sessions] = await Promise.all([
      needsRevenue ? a.fetchPurchases(supabaseAdmin, scope) : Promise.resolve([]),
      needsSessions ? a.fetchSessions(supabaseAdmin, scope) : Promise.resolve([]),
    ]);
    summary = a.summarize(purchases, sessions);
    trend = metrics.includes("trend")
      ? a
          .timeseries(purchases, sessions, from, to)
          .map((p) => ({ bucket: p.bucket, value: p.visitors }))
      : [];
  }

  if (metrics.includes("live_visitors") && !site?.ga_property_id) {
    const since = new Date(Date.now() - 5 * 60_000).toISOString();
    const { data: events } = await supabaseAdmin
      .from("events")
      .select("visitor_id")
      .eq("site_id", row.site_id)
      .gte("occurred_at", since)
      .limit(5000);
    live = new Set((events ?? []).map((e) => e.visitor_id)).size;
  }

  const all: Record<ShareMetric, number> = {
    visitors: summary.visitors,
    live_visitors: live,
    views: summary.views,
    revenue: summary.revenueMinor,
    purchases: summary.purchases,
    conversion_rate: summary.conversionRate,
    rpv: summary.rpvMinor,
    trend: 0,
  };

  const values: Partial<Record<ShareMetric, number>> = {};
  for (const m of metrics) {
    if (m === "trend") continue;
    values[m] = all[m];
  }

  // Access accounting is best-effort and never blocks the response.
  void supabaseAdmin
    .from("shared_dashboards")
    .update({
      access_count: (row.access_count ?? 0) + 1,
      last_accessed_at: new Date().toISOString(),
    })
    .eq("id", row.id);

  return {
    status: "ok",
    title: row.title?.trim() || "Shared dashboard",
    siteLabel: site?.name || site?.domain || "Website",
    rangeKind: row.range_kind,
    rangeId: row.range_id,
    from,
    to,
    expiresAt: row.expires_at,
    updatedAt: new Date().toISOString(),
    currency: summary.currency || site?.currency || "USD",
    metrics,
    values,
    trend,
  };
}
