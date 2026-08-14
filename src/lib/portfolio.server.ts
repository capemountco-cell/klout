/**
 * Portfolio card metrics: one row per site with a 30-day trend, live traffic
 * and the site's own historical baseline for surge detection.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/integrations/supabase/types";

type DB = SupabaseClient<Database>;

export type PortfolioPoint = {
  day: string;
  visitors: number;
  pageviews: number;
  revenueMinor: number;
};

export type PortfolioSite = {
  siteId: string;
  visitors30: number;
  sessions30: number;
  pageviews30: number;
  revenueMinor30: number;
  currency: string | null;
  liveVisitors: number;
  /** Median visitors in a comparable 5-minute window, same weekday+hour, last 4 weeks. */
  expectedLive: number;
  events30: number;
  lastEventAt: string | null;
  series: PortfolioPoint[];
};

export async function loadPortfolio(db: DB, siteIds: string[]): Promise<PortfolioSite[]> {
  if (siteIds.length === 0) return [];
  const { data } = await db.rpc("portfolio_overview", { _site_ids: siteIds });
  const rows = Array.isArray(data) ? (data as Record<string, unknown>[]) : [];
  return rows.map((r) => ({
    siteId: String(r["siteId"]),
    visitors30: Number(r["visitors30"] ?? 0),
    sessions30: Number(r["sessions30"] ?? 0),
    pageviews30: Number(r["pageviews30"] ?? 0),
    revenueMinor30: Number(r["revenueMinor30"] ?? 0),
    currency: (r["currency"] as string | null) ?? null,
    liveVisitors: Number(r["liveVisitors"] ?? 0),
    expectedLive: Number(r["expectedLive"] ?? 0),
    events30: Number(r["events30"] ?? 0),
    lastEventAt: (r["lastEventAt"] as string | null) ?? null,
    series: (Array.isArray(r["series"]) ? (r["series"] as Record<string, unknown>[]) : []).map(
      (p) => ({
        day: String(p["day"]),
        visitors: Number(p["visitors"] ?? 0),
        pageviews: Number(p["pageviews"] ?? 0),
        revenueMinor: Number(p["revenueMinor"] ?? 0),
      }),
    ),
  }));
}
