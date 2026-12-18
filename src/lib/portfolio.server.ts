/**
 * Batched portfolio metrics: one RPC returns every visible site's 60-day daily
 * series (so current and previous 30-day windows come from one request), its
 * live traffic, its own historical baseline and tracker-health signals.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/integrations/supabase/types";

type DB = SupabaseClient<Database>;

export type PortfolioPoint = {
  day: string;
  visitors: number;
  sessions: number;
  pageviews: number;
  bounced: number;
  durationSeconds: number;
  revenueMinor: number;
  purchases: number;
  payers: number;
  goals: number;
};

export type PortfolioSite = {
  siteId: string;
  currency: string;
  createdAt: string | null;
  liveVisitors: number;
  /** Pageviews in the last 30 minutes. */
  views30min: number;
  events30: number;
  lastEventAt: string | null;
  /** Median visitors in a comparable 5-minute window, same weekday+hour, last 4 weeks. */
  expectedLive: number;
  /** 60 daily points, oldest first. The last 30 are the current window. */
  series: PortfolioPoint[];
  /** Why this site's numbers couldn't be loaded, when they couldn't. */
  notice?: string;
};

/** A site whose data couldn't be read: 60 zero days, so charts still align. */
export function emptyPortfolioSite(
  siteId: string,
  currency: string,
  notice: string,
): PortfolioSite {
  const today = new Date();
  const series: PortfolioPoint[] = Array.from({ length: 60 }, (_, i) => {
    const d = new Date(
      Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - 59 + i),
    );
    return {
      day: d.toISOString().slice(0, 10),
      visitors: 0,
      sessions: 0,
      pageviews: 0,
      bounced: 0,
      durationSeconds: 0,
      revenueMinor: 0,
      purchases: 0,
      payers: 0,
      goals: 0,
    };
  });
  return {
    siteId,
    currency,
    createdAt: null,
    liveVisitors: 0,
    views30min: 0,
    events30: 0,
    lastEventAt: null,
    expectedLive: 0,
    series,
    notice,
  };
}

/** Restores the caller's site order after GA and tracker rows are combined. */
export function orderLike<T extends { siteId: string }>(siteIds: string[], rows: T[]): T[] {
  const index = new Map(siteIds.map((id, i) => [id, i]));
  return [...rows].sort((a, b) => (index.get(a.siteId) ?? 0) - (index.get(b.siteId) ?? 0));
}

function num(v: unknown): number {
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
}

function toPoint(p: Record<string, unknown>): PortfolioPoint {
  return {
    day: String(p["day"]),
    visitors: num(p["visitors"]),
    sessions: num(p["sessions"]),
    pageviews: num(p["pageviews"]),
    bounced: num(p["bounced"]),
    durationSeconds: num(p["durationSeconds"]),
    revenueMinor: num(p["revenueMinor"]),
    purchases: num(p["purchases"]),
    payers: num(p["payers"]),
    goals: num(p["goals"]),
  };
}

function toSeries(v: unknown): PortfolioPoint[] {
  return (Array.isArray(v) ? (v as Record<string, unknown>[]) : []).map(toPoint);
}

export async function loadPortfolio(db: DB, siteIds: string[]): Promise<PortfolioSite[]> {
  if (siteIds.length === 0) return [];
  const { data, error } = await db.rpc("portfolio_overview", { _site_ids: siteIds });
  if (error) throw new Error(error.message);
  const rows = Array.isArray(data) ? (data as Record<string, unknown>[]) : [];
  return rows.map((r) => ({
    siteId: String(r["siteId"]),
    currency: (r["currency"] as string | null) ?? "USD",
    createdAt: (r["createdAt"] as string | null) ?? null,
    liveVisitors: num(r["liveVisitors"]),
    views30min: num(r["views30min"]),
    events30: num(r["events30"]),
    lastEventAt: (r["lastEventAt"] as string | null) ?? null,
    expectedLive: num(r["expectedLive"]),
    series: toSeries(r["series"]),
  }));
}

export type PortfolioDaily = { siteId: string; series: PortfolioPoint[] };

/** Daily series for an arbitrary window — used by the comparison view. */
export async function loadPortfolioRange(
  db: DB,
  siteIds: string[],
  from: string,
  to: string,
): Promise<PortfolioDaily[]> {
  if (siteIds.length === 0) return [];
  const { data, error } = await db.rpc("portfolio_daily", {
    _site_ids: siteIds,
    _from: from,
    _to: to,
  });
  if (error) throw new Error(error.message);
  const rows = Array.isArray(data) ? (data as Record<string, unknown>[]) : [];
  return rows.map((r) => ({ siteId: String(r["siteId"]), series: toSeries(r["series"]) }));
}
