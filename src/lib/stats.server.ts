/**
 * Server-only web-analytics layer.
 *
 * Every metric is aggregated by a Postgres function (`stats_*`) running under
 * the caller's RLS-scoped client, so raw events never leave the database and
 * a user can only ever read their own sites.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/integrations/supabase/types";

import type { DataNotice, DataSource } from "./data-source";

type DB = SupabaseClient<Database>;

export type Granularity = "hour" | "day" | "month";
export type CompareMode = "previous" | "yoy" | "none";

export type StatsScope = {
  siteIds: string[];
  from: string;
  to: string;
  granularity: Granularity;
  excludeBounces: boolean;
  compare: CompareMode;
};

export type Totals = {
  visitors: number;
  sessions: number;
  pageviews: number;
  bouncedSessions: number;
  avgDurationSeconds: number;
  medianDurationSeconds: number;
  pagesPerVisit: number;
  newVisitors: number;
  returningVisitors: number;
  uniqueDevices: number;
  activeSessions: number;
  goalCompletions: number;
  lastEventAt: string | null;
  jsErrors: number;
  vitals: Record<string, number>;
};

export type BreakdownRow = {
  key: string;
  visitors: number;
  sessions: number;
  pageviews: number;
  bounceRate: number;
  avgDuration: number;
};

export type SeriesPoint = {
  bucket: string;
  visitors: number;
  sessions: number;
  pageviews: number;
};

export const DIMENSIONS = [
  "page",
  "entry",
  "exit",
  "referrer",
  "channel",
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "country",
  "device",
  "browser",
  "os",
  "viewport",
  "visitor_type",
  "goal_event",
  "error",
] as const;

export type Dimension = (typeof DIMENSIONS)[number];

export const EMPTY_TOTALS: Totals = {
  visitors: 0,
  sessions: 0,
  pageviews: 0,
  bouncedSessions: 0,
  avgDurationSeconds: 0,
  medianDurationSeconds: 0,
  pagesPerVisit: 0,
  newVisitors: 0,
  returningVisitors: 0,
  uniqueDevices: 0,
  activeSessions: 0,
  goalCompletions: 0,
  lastEventAt: null,
  jsErrors: 0,
  vitals: {},
};

function asTotals(value: unknown): Totals {
  if (!value || typeof value !== "object") return EMPTY_TOTALS;
  const v = value as Record<string, unknown>;
  const num = (k: string) => Number(v[k] ?? 0) || 0;
  return {
    visitors: num("visitors"),
    sessions: num("sessions"),
    pageviews: num("pageviews"),
    bouncedSessions: num("bouncedSessions"),
    avgDurationSeconds: num("avgDurationSeconds"),
    medianDurationSeconds: num("medianDurationSeconds"),
    pagesPerVisit: num("pagesPerVisit"),
    newVisitors: num("newVisitors"),
    returningVisitors: num("returningVisitors"),
    uniqueDevices: num("uniqueDevices"),
    activeSessions: num("activeSessions"),
    goalCompletions: num("goalCompletions"),
    lastEventAt: (v["lastEventAt"] as string | null) ?? null,
    jsErrors: num("jsErrors"),
    vitals: (v["vitals"] as Record<string, number>) ?? {},
  };
}

function asRows(value: unknown): BreakdownRow[] {
  if (!Array.isArray(value)) return [];
  return value.map((r) => {
    const row = r as Record<string, unknown>;
    return {
      key: String(row["key"] ?? "(unknown)"),
      visitors: Number(row["visitors"] ?? 0),
      sessions: Number(row["sessions"] ?? 0),
      pageviews: Number(row["pageviews"] ?? 0),
      bounceRate: Number(row["bounceRate"] ?? 0),
      avgDuration: Number(row["avgDuration"] ?? 0),
    };
  });
}

export function shiftPeriod(scope: { from: string; to: string }, mode: CompareMode) {
  const from = new Date(scope.from).getTime();
  const to = new Date(scope.to).getTime();
  if (mode === "yoy") {
    const shift = (iso: string) => {
      const d = new Date(iso);
      d.setUTCFullYear(d.getUTCFullYear() - 1);
      return d.toISOString();
    };
    return { from: shift(scope.from), to: shift(scope.to) };
  }
  const span = to - from;
  return { from: new Date(from - span).toISOString(), to: new Date(from).toISOString() };
}

export async function fetchTotals(
  db: DB,
  siteIds: string[],
  from: string,
  to: string,
  excludeBounces: boolean,
): Promise<Totals> {
  const { data } = await db.rpc("stats_totals", {
    _site_ids: siteIds,
    _from: from,
    _to: to,
    _exclude_bounces: excludeBounces,
  });
  return asTotals(data);
}

export async function fetchSeries(
  db: DB,
  siteIds: string[],
  from: string,
  to: string,
  granularity: Granularity,
): Promise<SeriesPoint[]> {
  const { data } = await db.rpc("stats_timeseries", {
    _site_ids: siteIds,
    _from: from,
    _to: to,
    _granularity: granularity,
  });
  if (!Array.isArray(data)) return [];
  return data.map((r) => {
    const row = r as Record<string, unknown>;
    return {
      bucket: String(row["bucket"]),
      visitors: Number(row["visitors"] ?? 0),
      sessions: Number(row["sessions"] ?? 0),
      pageviews: Number(row["pageviews"] ?? 0),
    };
  });
}

export async function fetchBreakdown(
  db: DB,
  siteIds: string[],
  from: string,
  to: string,
  dimension: Dimension,
  limit = 12,
): Promise<BreakdownRow[]> {
  const { data } = await db.rpc("stats_breakdown", {
    _site_ids: siteIds,
    _from: from,
    _to: to,
    _dimension: dimension,
    _limit: limit,
  });
  return asRows(data);
}

export type StatsPayload = {
  totals: Totals;
  comparison: Totals | null;
  compare: CompareMode;
  series: SeriesPoint[];
  breakdowns: Record<Dimension, BreakdownRow[]>;
  freshAt: string;
  source: DataSource;
  notices: DataNotice[];
};

export async function loadStats(db: DB, scope: StatsScope): Promise<StatsPayload> {
  const compareWindow = scope.compare === "none" ? null : shiftPeriod(scope, scope.compare);

  const [totals, comparison, series, ...breakdowns] = await Promise.all([
    fetchTotals(db, scope.siteIds, scope.from, scope.to, scope.excludeBounces),
    compareWindow
      ? fetchTotals(db, scope.siteIds, compareWindow.from, compareWindow.to, scope.excludeBounces)
      : Promise.resolve(null),
    fetchSeries(db, scope.siteIds, scope.from, scope.to, scope.granularity),
    ...DIMENSIONS.map((d) => fetchBreakdown(db, scope.siteIds, scope.from, scope.to, d)),
  ]);

  const map = {} as Record<Dimension, BreakdownRow[]>;
  DIMENSIONS.forEach((d, i) => {
    map[d] = (breakdowns[i] as BreakdownRow[]) ?? [];
  });

  return {
    totals,
    comparison: comparison as Totals | null,
    compare: scope.compare,
    series,
    breakdowns: map,
    freshAt: new Date().toISOString(),
    source: "tracker",
    notices: [],
  };
}

export type LiveSnapshot = {
  activeVisitors: number;
  activeSessions: number;
  views5: number;
  events5: number;
  goals5: number;
  purchaseCount: number;
  revenueMinor: number;
  currency: string;
  series: { bucket: string; views: number }[];
  pages: { key: string; count: number }[];
  referrers: { key: string; count: number }[];
  campaigns: { key: string; count: number }[];
  countries: { key: string; count: number }[];
  devices: { key: string; count: number }[];
  feed: { type: string; label: string; at: string }[];
  /** Event names in the window (GA only; the tracker shows a feed instead). */
  events: { key: string; count: number }[];
  /** How far back the "active" counts look. */
  windowMinutes: number;
  source: DataSource;
  notices: DataNotice[];
};

export async function loadLive(db: DB, siteIds: string[]): Promise<LiveSnapshot> {
  const { data } = await db.rpc("stats_live", { _site_ids: siteIds });
  const v = (data ?? {}) as Record<string, unknown>;
  const list = (key: string) =>
    (Array.isArray(v[key]) ? (v[key] as Record<string, unknown>[]) : []).map((r) => ({
      key: String(r["key"] ?? "(unknown)"),
      count: Number(r["count"] ?? 0),
    }));
  return {
    activeVisitors: Number(v["activeVisitors"] ?? 0),
    activeSessions: Number(v["activeSessions"] ?? 0),
    views5: Number(v["views5"] ?? 0),
    events5: Number(v["events5"] ?? 0),
    goals5: Number(v["goals5"] ?? 0),
    purchaseCount: Number(v["purchaseCount"] ?? 0),
    revenueMinor: Number(v["revenueMinor"] ?? 0),
    currency: String(v["currency"] ?? "USD"),
    series: (Array.isArray(v["series"]) ? (v["series"] as Record<string, unknown>[]) : []).map(
      (r) => ({ bucket: String(r["bucket"]), views: Number(r["views"] ?? 0) }),
    ),
    pages: list("pages"),
    referrers: list("referrers"),
    campaigns: list("campaigns"),
    countries: list("countries"),
    devices: list("devices"),
    feed: (Array.isArray(v["feed"]) ? (v["feed"] as Record<string, unknown>[]) : []).map((r) => ({
      type: String(r["type"] ?? "event"),
      label: String(r["label"] ?? "event"),
      at: String(r["at"]),
    })),
    events: [],
    windowMinutes: 5,
    source: "tracker",
    notices: [],
  };
}
