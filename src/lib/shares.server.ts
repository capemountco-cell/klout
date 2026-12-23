/**
 * Server-only logic for read-only shared dashboards.
 *
 * Tokens are high-entropy random strings; only their SHA-256 hash is stored.
 * Public reads are validated (token, expiry, revocation) server-side and only
 * the explicitly selected aggregate statistics are returned.
 */
import type { PurchaseRow, SessionRow } from "./analytics.server";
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
  const tokenHash = await hashShareToken(token);
  const { supabasePublic } = await import("@/lib/supabase/client.public");

  // Metrics are known only after the share row is read, so ask for everything
  // the share might need; the database checks the token, expiry and window.
  const { data: raw } = await supabasePublic.rpc("klout_share_data", {
    _token_hash: tokenHash,
    _need_revenue: true,
    _need_sessions: true,
    _need_live: true,
  });
  const payload = raw as unknown as {
    share: ShareRow;
    site: { name: string | null; domain: string | null; currency: string } | null;
    from: string;
    to: string;
    purchases: PurchaseRow[];
    sessions: SessionRow[];
    live: number;
  } | null;
  if (!payload) return { status: "unavailable" };

  const row = payload.share;
  const site = payload.site;
  const metrics = sanitizeMetrics(row.metrics ?? []);
  const { from, to } = payload;
  const a = await import("./analytics.server");
  const purchases = payload.purchases ?? [];
  const sessions = payload.sessions ?? [];
  const summary = a.summarize(purchases, sessions);
  const live = metrics.includes("live_visitors") ? payload.live : 0;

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

  const trend = metrics.includes("trend")
    ? a
        .timeseries(purchases, sessions, from, to)
        .map((p) => ({ bucket: p.bucket, value: p.visitors }))
    : [];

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
