/**
 * Batched portfolio metrics: one RPC returns every visible site's 60-day daily
 * series (so current and previous 30-day windows come from one request), its
 * live traffic, its own historical baseline and tracker-health signals.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/lib/supabase/types";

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
};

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
  const { data, error } = await db.rpc("klout_portfolio_overview", { _site_ids: siteIds });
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
  const { data, error } = await db.rpc("klout_portfolio_daily", {
    _site_ids: siteIds,
    _from: from,
    _to: to,
  });
  if (error) throw new Error(error.message);
  const rows = Array.isArray(data) ? (data as Record<string, unknown>[]) : [];
  return rows.map((r) => ({ siteId: String(r["siteId"]), series: toSeries(r["series"]) }));
}
