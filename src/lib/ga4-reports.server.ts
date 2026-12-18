/**
 * GA4 -> app adapter.
 *
 * Every screen in the app was built against a handful of shapes (StatsPayload,
 * LiveSnapshot, PortfolioSite, the revenue Summary and rows). This module asks
 * the GA4 Data API for the equivalent reports and returns exactly those
 * shapes, so the screens don't need to know where the numbers came from.
 *
 * Mapping notes (GA4 has no equivalent for a few tracker figures):
 * - visitors = totalUsers, visits = sessions, pageviews = screenPageViews
 * - bounced sessions = sessions - engagedSessions (GA4's own definition)
 * - goal completions = keyEvents (GA4's renamed "conversions")
 * - revenue = purchaseRevenue, orders = ecommercePurchases,
 *   paying customers = totalPurchasers
 * - exit pages, JS errors, Web Vitals, unique devices and median visit length
 *   don't exist in GA4 and are reported as unavailable, not as zero.
 *
 * All report calls go through a GaRunner so tests can feed fixtures.
 */
import {
  GoogleNotConfiguredError,
  GoogleNotConnectedError,
  type GaDateRange,
  type GaReport,
  type GaReportRequest,
  type GaRunner,
} from "./ga4.server";
import type { DataNotice } from "./data-source";
import {
  averageLtv,
  averageOrderValue,
  conversionRate,
  revenuePerVisitor,
  type AttributionModel,
} from "./metrics";
import type { PortfolioDaily, PortfolioPoint, PortfolioSite } from "./portfolio.server";
import type {
  BreakdownRow as RevenueRow,
  SeriesPoint as TrendPoint,
  Summary,
} from "./analytics.server";
import {
  DIMENSIONS,
  EMPTY_TOTALS,
  shiftPeriod,
  type BreakdownRow,
  type Dimension,
  type Granularity,
  type LiveSnapshot,
  type SeriesPoint,
  type StatsPayload,
  type StatsScope,
  type Totals,
} from "./stats.server";

export type GaSite = {
  siteId: string;
  propertyId: string;
  timezone: string;
  currency: string;
  createdAt: string | null;
};

// ------------------------------------------------------------------ parsing

function num(value: string | undefined): number {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
}

type ParsedRow = { dims: string[]; m: Record<string, number> };

export function parseRows(report: GaReport, metrics: readonly string[]): ParsedRow[] {
  return (report.rows ?? []).map((row) => ({
    dims: (row.dimensionValues ?? []).map((d) => d.value ?? ""),
    m: Object.fromEntries(metrics.map((name, i) => [name, num(row.metricValues?.[i]?.value)])),
  }));
}

function firstRow(report: GaReport, metrics: readonly string[]): Record<string, number> {
  return parseRows(report, metrics)[0]?.m ?? Object.fromEntries(metrics.map((name) => [name, 0]));
}

const metricsOf = (names: readonly string[]) => names.map((name) => ({ name }));

/** The app stores money as amount x 100 for every currency. */
export function toMinor(amount: number): number {
  return Math.round(amount * 100);
}

// -------------------------------------------------------------------- dates

function zoneParts(date: Date, tz: string): Record<string, number> {
  let fmt: Intl.DateTimeFormat;
  try {
    fmt = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
  } catch {
    return zoneParts(date, "UTC");
  }
  const out: Record<string, number> = {};
  for (const p of fmt.formatToParts(date)) {
    if (p.type !== "literal") out[p.type] = Number(p.value);
  }
  return out;
}

const pad = (n: number, width = 2) => String(n).padStart(width, "0");

/** Calendar date (YYYY-MM-DD) of an instant in a time zone. */
export function ymdInZone(date: Date, tz: string): string {
  const p = zoneParts(date, tz);
  return `${p["year"]}-${pad(p["month"]!)}-${pad(p["day"]!)}`;
}

function zoneOffsetMs(ts: number, tz: string): number {
  const p = zoneParts(new Date(ts), tz);
  const asUtc = Date.UTC(
    p["year"]!,
    p["month"]! - 1,
    p["day"]!,
    p["hour"]!,
    p["minute"]!,
    p["second"]!,
  );
  return asUtc - Math.floor(ts / 1000) * 1000;
}

/** The instant a wall-clock time in `tz` happens, as ISO. */
export function zonedToIso(y: number, mo: number, d: number, h: number, tz: string): string {
  const guess = Date.UTC(y, mo - 1, d, h);
  const first = zoneOffsetMs(guess, tz);
  let ts = guess - first;
  const second = zoneOffsetMs(ts, tz);
  if (second !== first) ts = guess - second;
  return new Date(ts).toISOString();
}

export function addDays(ymd: string, days: number): string {
  const [y, m, d] = ymd.split("-").map(Number);
  const t = new Date(Date.UTC(y!, m! - 1, d! + days));
  return t.toISOString().slice(0, 10);
}

/** Every calendar date from start to end inclusive (capped at ~2 years). */
export function enumerateDates(start: string, end: string): string[] {
  const out: string[] = [];
  for (let day = start; day <= end && out.length < 800; day = addDays(day, 1)) out.push(day);
  return out;
}

const GA_MIN_DATE = "2015-08-14";

/** GA reports in whole days in the property's time zone. */
export function dateRangeFor(
  fromIso: string,
  toIso: string,
  tz: string,
  now = new Date(),
): GaDateRange {
  const today = ymdInZone(now, tz);
  let end = ymdInZone(new Date(toIso), tz);
  let start = ymdInZone(new Date(fromIso), tz);
  if (end > today) end = today;
  if (start > end) start = end;
  if (start < GA_MIN_DATE) start = GA_MIN_DATE;
  if (end < GA_MIN_DATE) end = GA_MIN_DATE;
  return { startDate: start, endDate: end };
}

const SERIES_DIMENSION: Record<Granularity, string> = {
  hour: "dateHour",
  day: "date",
  month: "yearMonth",
};

/** GA's compact bucket key ("20261218", "2026121809", "202612") -> ISO. */
export function bucketToIso(key: string, granularity: Granularity, tz: string): string {
  const y = Number(key.slice(0, 4));
  const mo = Number(key.slice(4, 6));
  if (granularity === "month") return zonedToIso(y, mo, 1, 0, tz);
  const d = Number(key.slice(6, 8));
  const h = granularity === "hour" ? Number(key.slice(8, 10)) : 0;
  return zonedToIso(y, mo, d, h, tz);
}

/** Every bucket key in the range, in GA's format, so gaps chart as zero. */
export function bucketKeys(range: GaDateRange, granularity: Granularity): string[] {
  const days = enumerateDates(range.startDate, range.endDate).map((d) => d.replace(/-/g, ""));
  if (granularity === "day") return days;
  if (granularity === "month") return Array.from(new Set(days.map((d) => d.slice(0, 6))));
  return days.flatMap((d) => Array.from({ length: 24 }, (_, h) => `${d}${pad(h)}`));
}

// --------------------------------------------------------- error handling

/** A notice list that ignores repeats of the same message. */
class Notices {
  private list: DataNotice[] = [];
  add(notice: DataNotice) {
    if (!this.list.some((n) => n.message === notice.message)) this.list.push(notice);
  }
  get all() {
    return this.list;
  }
}

function isAuthError(e: unknown): boolean {
  return e instanceof GoogleNotConnectedError || e instanceof GoogleNotConfiguredError;
}

export function connectNotice(e: unknown): DataNotice {
  return {
    kind: "connect",
    message: e instanceof Error ? e.message : "Connect Google Analytics to see this site's data.",
  };
}

/**
 * Run one report; a failure becomes a notice and an empty report so the rest
 * of the page still renders. Auth failures are re-thrown: nothing will work.
 */
async function attempt(notices: Notices, load: () => Promise<GaReport>): Promise<GaReport> {
  try {
    return await load();
  } catch (e) {
    if (isAuthError(e)) throw e;
    notices.add({
      kind: "error",
      message: `Google Analytics: ${e instanceof Error ? e.message : String(e)}`,
    });
    return {};
  }
}

function noteThresholding(notices: Notices, report: GaReport) {
  if (report.metadata?.subjectToThresholding) {
    notices.add({
      kind: "info",
      message:
        "Google Analytics withheld some low numbers to protect user privacy (data thresholding), so small rows may be missing.",
    });
  }
}

// -------------------------------------------------------------------- stats

const TOTAL_METRICS = [
  "totalUsers",
  "newUsers",
  "sessions",
  "engagedSessions",
  "screenPageViews",
  "averageSessionDuration",
  "keyEvents",
] as const;

const ROW_METRICS = [
  "totalUsers",
  "sessions",
  "screenPageViews",
  "bounceRate",
  "averageSessionDuration",
] as const;

const EVENT_METRICS = ["totalUsers", "eventCount"] as const;

/** Which GA dimension answers each breakdown card. */
export const GA_BREAKDOWN_DIMENSIONS: Partial<Record<Dimension, string>> = {
  page: "pagePath",
  entry: "landingPage",
  referrer: "sessionSource",
  channel: "sessionDefaultChannelGroup",
  utm_source: "sessionSourceMedium",
  utm_medium: "sessionMedium",
  utm_campaign: "sessionCampaignName",
  country: "country",
  device: "deviceCategory",
  browser: "browser",
  os: "operatingSystem",
  viewport: "screenResolution",
  visitor_type: "newVsReturning",
  goal_event: "eventName",
};

const BREAKDOWN_LIMIT = 12;

export function totalsFromGa(m: Record<string, number>, activeNow: number): Totals {
  const sessions = m["sessions"] ?? 0;
  const pageviews = m["screenPageViews"] ?? 0;
  const visitors = m["totalUsers"] ?? 0;
  const newUsers = m["newUsers"] ?? 0;
  return {
    ...EMPTY_TOTALS,
    visitors,
    sessions,
    pageviews,
    bouncedSessions: Math.max(0, sessions - (m["engagedSessions"] ?? 0)),
    avgDurationSeconds: m["averageSessionDuration"] ?? 0,
    pagesPerVisit: sessions > 0 ? pageviews / sessions : 0,
    newVisitors: newUsers,
    returningVisitors: Math.max(0, visitors - newUsers),
    activeSessions: activeNow,
    goalCompletions: m["keyEvents"] ?? 0,
    vitals: {},
  };
}

function breakdownRequest(range: GaDateRange, dimension: Dimension): GaReportRequest | null {
  const name = GA_BREAKDOWN_DIMENSIONS[dimension];
  if (!name) return null;
  if (dimension === "goal_event") {
    return {
      dateRanges: [range],
      dimensions: [{ name }],
      metrics: metricsOf(EVENT_METRICS),
      orderBys: [{ metric: { metricName: "eventCount" }, desc: true }],
      limit: BREAKDOWN_LIMIT,
    };
  }
  return {
    dateRanges: [range],
    dimensions: [{ name }],
    metrics: metricsOf(ROW_METRICS),
    orderBys: [
      {
        metric: { metricName: dimension === "page" ? "screenPageViews" : "sessions" },
        desc: true,
      },
    ],
    limit: BREAKDOWN_LIMIT,
  };
}

export function breakdownRowsFromGa(report: GaReport, dimension: Dimension): BreakdownRow[] {
  if (dimension === "goal_event") {
    return parseRows(report, EVENT_METRICS).map((r) => ({
      key: r.dims[0] || "(not set)",
      visitors: r.m["totalUsers"] ?? 0,
      sessions: 0,
      pageviews: r.m["eventCount"] ?? 0,
      bounceRate: 0,
      avgDuration: 0,
    }));
  }
  return parseRows(report, ROW_METRICS).map((r) => ({
    key: r.dims[0] || "(not set)",
    visitors: r.m["totalUsers"] ?? 0,
    sessions: r.m["sessions"] ?? 0,
    pageviews: r.m["screenPageViews"] ?? 0,
    bounceRate: r.m["bounceRate"] ?? 0,
    avgDuration: r.m["averageSessionDuration"] ?? 0,
  }));
}

export function seriesFromGa(
  report: GaReport,
  range: GaDateRange,
  granularity: Granularity,
  tz: string,
  window?: { from: string; to: string },
): SeriesPoint[] {
  const byKey = new Map(
    parseRows(report, ["totalUsers", "sessions", "screenPageViews"]).map((r) => [r.dims[0]!, r.m]),
  );
  let points = bucketKeys(range, granularity).map((key) => {
    const m = byKey.get(key);
    return {
      bucket: bucketToIso(key, granularity, tz),
      visitors: m?.["totalUsers"] ?? 0,
      sessions: m?.["sessions"] ?? 0,
      pageviews: m?.["screenPageViews"] ?? 0,
    };
  });
  if (granularity === "hour" && window) {
    // Hourly buckets can be trimmed to the exact window (and never the future).
    const from = new Date(window.from).getTime() - 3_600_000;
    const to = Math.min(new Date(window.to).getTime(), Date.now());
    points = points.filter((p) => {
      const t = new Date(p.bucket).getTime();
      return t >= from && t <= to;
    });
  }
  return points;
}

async function statsForSite(run: GaRunner, site: GaSite, scope: StatsScope): Promise<StatsPayload> {
  const notices = new Notices();
  const tz = site.timezone;
  const range = dateRangeFor(scope.from, scope.to, tz);
  const compareWindow = scope.compare === "none" ? null : shiftPeriod(scope, scope.compare);
  const compareRange = compareWindow
    ? dateRangeFor(compareWindow.from, compareWindow.to, tz)
    : null;
  const totalsRequest = (r: GaDateRange): GaReportRequest => ({
    dateRanges: [r],
    metrics: metricsOf(TOTAL_METRICS),
  });
  const seriesDim = SERIES_DIMENSION[scope.granularity];

  const breakdownDims = DIMENSIONS.filter((d) => GA_BREAKDOWN_DIMENSIONS[d]);

  const [totalsReport, compareReport, seriesReport, liveReport, ...breakdownReports] =
    await Promise.all([
      attempt(notices, () => run.report(site.propertyId, totalsRequest(range))),
      compareRange
        ? attempt(notices, () => run.report(site.propertyId, totalsRequest(compareRange)))
        : Promise.resolve(null),
      attempt(notices, () =>
        run.report(site.propertyId, {
          dateRanges: [range],
          dimensions: [{ name: seriesDim }],
          metrics: metricsOf(["totalUsers", "sessions", "screenPageViews"]),
          orderBys: [{ dimension: { dimensionName: seriesDim } }],
          limit: 10_000,
        }),
      ),
      attempt(notices, () =>
        run.realtime(site.propertyId, { metrics: metricsOf(["activeUsers"]) }),
      ),
      ...breakdownDims.map((d) =>
        attempt(notices, () => run.report(site.propertyId, breakdownRequest(range, d)!)),
      ),
    ]);

  noteThresholding(notices, totalsReport);
  const activeNow = firstRow(liveReport, ["activeUsers"])["activeUsers"] ?? 0;

  const breakdowns = Object.fromEntries(DIMENSIONS.map((d) => [d, []])) as unknown as Record<
    Dimension,
    BreakdownRow[]
  >;
  breakdownDims.forEach((d, i) => {
    breakdowns[d] = breakdownRowsFromGa(breakdownReports[i] ?? {}, d);
  });

  return {
    totals: totalsFromGa(firstRow(totalsReport, TOTAL_METRICS), activeNow),
    comparison: compareReport ? totalsFromGa(firstRow(compareReport, TOTAL_METRICS), 0) : null,
    compare: scope.compare,
    series: seriesFromGa(seriesReport, range, scope.granularity, tz, scope),
    breakdowns,
    freshAt: new Date().toISOString(),
    source: "ga4",
    notices: notices.all,
  };
}

export function emptyStats(
  scope: Pick<StatsScope, "compare">,
  notices: DataNotice[],
): StatsPayload {
  return {
    totals: EMPTY_TOTALS,
    comparison: null,
    compare: scope.compare,
    series: [],
    breakdowns: Object.fromEntries(DIMENSIONS.map((d) => [d, []])) as unknown as Record<
      Dimension,
      BreakdownRow[]
    >,
    freshAt: new Date().toISOString(),
    source: "ga4",
    notices,
  };
}

export async function gaStats(
  run: GaRunner,
  sites: GaSite[],
  scope: StatsScope,
): Promise<StatsPayload> {
  const payloads = await Promise.all(sites.map((site) => statsForSite(run, site, scope)));
  return mergeStats(payloads);
}

// --- merging (several sites, or GA + tracker sites in one selection) --------

function mergeTotals(list: Totals[]): Totals {
  if (list.length === 1) return list[0]!;
  const sum = (pick: (t: Totals) => number) => list.reduce((n, t) => n + pick(t), 0);
  const sessions = sum((t) => t.sessions);
  const pageviews = sum((t) => t.pageviews);
  const weighted = (pick: (t: Totals) => number) =>
    sessions > 0 ? list.reduce((n, t) => n + pick(t) * t.sessions, 0) / sessions : 0;
  const lastEvents = list.map((t) => t.lastEventAt).filter((v): v is string => Boolean(v));
  return {
    visitors: sum((t) => t.visitors),
    sessions,
    pageviews,
    bouncedSessions: sum((t) => t.bouncedSessions),
    avgDurationSeconds: weighted((t) => t.avgDurationSeconds),
    medianDurationSeconds: weighted((t) => t.medianDurationSeconds),
    pagesPerVisit: sessions > 0 ? pageviews / sessions : 0,
    newVisitors: sum((t) => t.newVisitors),
    returningVisitors: sum((t) => t.returningVisitors),
    uniqueDevices: sum((t) => t.uniqueDevices),
    activeSessions: sum((t) => t.activeSessions),
    goalCompletions: sum((t) => t.goalCompletions),
    lastEventAt: lastEvents.sort().at(-1) ?? null,
    jsErrors: sum((t) => t.jsErrors),
    vitals: list.find((t) => Object.keys(t.vitals).length > 0)?.vitals ?? {},
  };
}

export function mergeBreakdownRows(
  lists: BreakdownRow[][],
  limit = BREAKDOWN_LIMIT,
): BreakdownRow[] {
  if (lists.length === 1) return lists[0]!;
  const map = new Map<string, BreakdownRow & { bounceW: number; durW: number }>();
  for (const row of lists.flat()) {
    const cur = map.get(row.key) ?? {
      key: row.key,
      visitors: 0,
      sessions: 0,
      pageviews: 0,
      bounceRate: 0,
      avgDuration: 0,
      bounceW: 0,
      durW: 0,
    };
    cur.visitors += row.visitors;
    cur.sessions += row.sessions;
    cur.pageviews += row.pageviews;
    cur.bounceW += row.bounceRate * row.sessions;
    cur.durW += row.avgDuration * row.sessions;
    map.set(row.key, cur);
  }
  return Array.from(map.values())
    .map(({ bounceW, durW, ...row }) => ({
      ...row,
      bounceRate: row.sessions > 0 ? bounceW / row.sessions : 0,
      avgDuration: row.sessions > 0 ? durW / row.sessions : 0,
    }))
    .sort((a, b) => (b.pageviews || b.sessions) - (a.pageviews || a.sessions))
    .slice(0, limit);
}

function mergeSeries(lists: SeriesPoint[][]): SeriesPoint[] {
  if (lists.length === 1) return lists[0]!;
  const map = new Map<string, SeriesPoint>();
  for (const p of lists.flat()) {
    const cur = map.get(p.bucket) ?? { bucket: p.bucket, visitors: 0, sessions: 0, pageviews: 0 };
    cur.visitors += p.visitors;
    cur.sessions += p.sessions;
    cur.pageviews += p.pageviews;
    map.set(p.bucket, cur);
  }
  return Array.from(map.values()).sort((a, b) => a.bucket.localeCompare(b.bucket));
}

function dedupeNotices(list: DataNotice[]): DataNotice[] {
  const seen = new Set<string>();
  return list.filter((n) => (seen.has(n.message) ? false : (seen.add(n.message), true)));
}

export function mergeStats(payloads: StatsPayload[]): StatsPayload {
  if (payloads.length === 1) return payloads[0]!;
  const first = payloads[0]!;
  const comparisons = payloads.map((p) => p.comparison);
  const sources = new Set(payloads.map((p) => p.source));
  return {
    totals: mergeTotals(payloads.map((p) => p.totals)),
    comparison: comparisons.every((c): c is Totals => c !== null) ? mergeTotals(comparisons) : null,
    compare: first.compare,
    series: mergeSeries(payloads.map((p) => p.series)),
    breakdowns: Object.fromEntries(
      DIMENSIONS.map((d) => [d, mergeBreakdownRows(payloads.map((p) => p.breakdowns[d] ?? []))]),
    ) as unknown as Record<Dimension, BreakdownRow[]>,
    freshAt: new Date().toISOString(),
    source: sources.size === 1 ? first.source : "mixed",
    notices: dedupeNotices(payloads.flatMap((p) => p.notices)),
  };
}

// --------------------------------------------------------------------- live

const LIVE_WINDOW_MINUTES = 30;

async function liveForSite(run: GaRunner, site: GaSite, now: number): Promise<LiveSnapshot> {
  const notices = new Notices();
  const list = (report: GaReport, metric: string) =>
    parseRows(report, [metric]).map((r) => ({
      key: r.dims[0] || "(not set)",
      count: r.m[metric] ?? 0,
    }));
  const top = (dimension: string, metric: string): GaReportRequest => ({
    dimensions: [{ name: dimension }],
    metrics: [{ name: metric }],
    orderBys: [{ metric: { metricName: metric }, desc: true }],
    limit: 10,
  });

  const [totalReport, minuteReport, keyEventReport, pages, countries, devices, events] =
    await Promise.all([
      attempt(notices, () =>
        run.realtime(site.propertyId, { metrics: metricsOf(["activeUsers", "eventCount"]) }),
      ),
      attempt(notices, () =>
        run.realtime(site.propertyId, {
          dimensions: [{ name: "minutesAgo" }],
          metrics: metricsOf(["screenPageViews", "eventCount"]),
          limit: 60,
        }),
      ),
      // Key events are asked for on their own: if a property can't report them
      // in realtime, the views chart above must still work.
      run
        .realtime(site.propertyId, {
          dimensions: [{ name: "minutesAgo" }],
          metrics: metricsOf(["keyEvents"]),
          limit: 60,
        })
        .catch((e: unknown) => {
          if (isAuthError(e)) throw e;
          return {} as GaReport;
        }),
      attempt(notices, () =>
        run.realtime(site.propertyId, top("unifiedScreenName", "screenPageViews")),
      ),
      attempt(notices, () => run.realtime(site.propertyId, top("country", "activeUsers"))),
      attempt(notices, () => run.realtime(site.propertyId, top("deviceCategory", "activeUsers"))),
      attempt(notices, () => run.realtime(site.propertyId, top("eventName", "eventCount"))),
    ]);

  const minutes = new Map(
    parseRows(minuteReport, ["screenPageViews", "eventCount"]).map((r) => [Number(r.dims[0]), r.m]),
  );
  for (const r of parseRows(keyEventReport, ["keyEvents"])) {
    const minute = Number(r.dims[0]);
    minutes.set(minute, { ...minutes.get(minute), keyEvents: r.m["keyEvents"] ?? 0 });
  }
  const lastFive = (metric: string) =>
    [0, 1, 2, 3, 4].reduce((n, minute) => n + (minutes.get(minute)?.[metric] ?? 0), 0);
  const total = firstRow(totalReport, ["activeUsers", "eventCount"]);
  const minuteMs = 60_000;
  const nowMinute = Math.floor(now / minuteMs) * minuteMs;

  return {
    activeVisitors: total["activeUsers"] ?? 0,
    activeSessions: total["activeUsers"] ?? 0,
    views5: lastFive("screenPageViews"),
    events5: lastFive("eventCount"),
    goals5: lastFive("keyEvents"),
    purchaseCount: 0,
    revenueMinor: 0,
    currency: site.currency,
    series: Array.from({ length: LIVE_WINDOW_MINUTES }, (_, i) => {
      const minutesAgo = LIVE_WINDOW_MINUTES - 1 - i;
      return {
        bucket: new Date(nowMinute - minutesAgo * minuteMs).toISOString(),
        views: minutes.get(minutesAgo)?.["screenPageViews"] ?? 0,
      };
    }),
    pages: list(pages, "screenPageViews"),
    referrers: [],
    campaigns: [],
    countries: list(countries, "activeUsers"),
    devices: list(devices, "activeUsers"),
    feed: [],
    events: list(events, "eventCount"),
    windowMinutes: LIVE_WINDOW_MINUTES,
    source: "ga4",
    notices: notices.all,
  };
}

function mergeCounts(lists: { key: string; count: number }[][]) {
  const map = new Map<string, number>();
  for (const row of lists.flat()) map.set(row.key, (map.get(row.key) ?? 0) + row.count);
  return Array.from(map, ([key, count]) => ({ key, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 10);
}

export function mergeLive(list: LiveSnapshot[]): LiveSnapshot {
  if (list.length === 1) return list[0]!;
  const first = list[0]!;
  const sum = (pick: (s: LiveSnapshot) => number) => list.reduce((n, s) => n + pick(s), 0);
  const series = new Map<string, number>();
  for (const p of list.flatMap((s) => s.series)) {
    series.set(p.bucket, (series.get(p.bucket) ?? 0) + p.views);
  }
  const sources = new Set(list.map((s) => s.source));
  return {
    activeVisitors: sum((s) => s.activeVisitors),
    activeSessions: sum((s) => s.activeSessions),
    views5: sum((s) => s.views5),
    events5: sum((s) => s.events5),
    goals5: sum((s) => s.goals5),
    purchaseCount: sum((s) => s.purchaseCount),
    revenueMinor: sum((s) => (s.currency === first.currency ? s.revenueMinor : 0)),
    currency: first.currency,
    series: Array.from(series, ([bucket, views]) => ({ bucket, views })).sort((a, b) =>
      a.bucket.localeCompare(b.bucket),
    ),
    pages: mergeCounts(list.map((s) => s.pages)),
    referrers: mergeCounts(list.map((s) => s.referrers)),
    campaigns: mergeCounts(list.map((s) => s.campaigns)),
    countries: mergeCounts(list.map((s) => s.countries)),
    devices: mergeCounts(list.map((s) => s.devices)),
    feed: list
      .flatMap((s) => s.feed)
      .sort((a, b) => b.at.localeCompare(a.at))
      .slice(0, 30),
    events: mergeCounts(list.map((s) => s.events)),
    windowMinutes: Math.max(...list.map((s) => s.windowMinutes)),
    source: sources.size === 1 ? first.source : "mixed",
    notices: dedupeNotices(list.flatMap((s) => s.notices)),
  };
}

export function emptyLive(currency: string, notices: DataNotice[]): LiveSnapshot {
  return {
    activeVisitors: 0,
    activeSessions: 0,
    views5: 0,
    events5: 0,
    goals5: 0,
    purchaseCount: 0,
    revenueMinor: 0,
    currency,
    series: [],
    pages: [],
    referrers: [],
    campaigns: [],
    countries: [],
    devices: [],
    feed: [],
    events: [],
    windowMinutes: LIVE_WINDOW_MINUTES,
    source: "ga4",
    notices,
  };
}

export async function gaLive(
  run: GaRunner,
  sites: GaSite[],
  now = Date.now(),
): Promise<LiveSnapshot> {
  return mergeLive(await Promise.all(sites.map((site) => liveForSite(run, site, now))));
}

// ---------------------------------------------------------------- portfolio

const PORTFOLIO_METRICS = [
  "totalUsers",
  "sessions",
  "screenPageViews",
  "engagedSessions",
  "averageSessionDuration",
  "purchaseRevenue",
  "ecommercePurchases",
  "totalPurchasers",
  "keyEvents",
] as const;

function dailyRequest(startDate: string, endDate: string): GaReportRequest {
  return {
    dateRanges: [{ startDate, endDate }],
    dimensions: [{ name: "date" }],
    metrics: metricsOf(PORTFOLIO_METRICS),
    orderBys: [{ dimension: { dimensionName: "date" } }],
    limit: 1000,
  };
}

/** Zero-filled daily points, one per date in `days` (YYYY-MM-DD). */
export function dailyPointsFromGa(report: GaReport, days: string[]): PortfolioPoint[] {
  const byDay = new Map(parseRows(report, PORTFOLIO_METRICS).map((r) => [r.dims[0]!, r.m]));
  return days.map((day) => {
    const m = byDay.get(day.replace(/-/g, ""));
    const sessions = m?.["sessions"] ?? 0;
    return {
      day,
      visitors: m?.["totalUsers"] ?? 0,
      sessions,
      pageviews: m?.["screenPageViews"] ?? 0,
      bounced: Math.max(0, sessions - (m?.["engagedSessions"] ?? 0)),
      durationSeconds: (m?.["averageSessionDuration"] ?? 0) * sessions,
      revenueMinor: toMinor(m?.["purchaseRevenue"] ?? 0),
      purchases: m?.["ecommercePurchases"] ?? 0,
      payers: m?.["totalPurchasers"] ?? 0,
      goals: m?.["keyEvents"] ?? 0,
    };
  });
}

/**
 * GA's activeUsers covers the last 30 minutes. A rough expectation for that
 * window is the recent daily average spread across the day's 48 half-hours.
 */
export function expectedLiveFromDaily(series: PortfolioPoint[]): number {
  const history = series.slice(-29, -1);
  if (history.length === 0) return 0;
  const avgDaily = history.reduce((n, p) => n + p.visitors, 0) / history.length;
  return avgDaily / 48;
}

async function portfolioForSite(run: GaRunner, site: GaSite, now: Date): Promise<PortfolioSite> {
  const end = ymdInZone(now, site.timezone);
  const start = addDays(end, -59);
  const days = enumerateDates(start, end);
  let report: GaReport = {};
  let live: GaReport = {};
  let notice: string | undefined;
  try {
    [report, live] = await Promise.all([
      run.report(site.propertyId, dailyRequest(start, end)),
      run
        .realtime(site.propertyId, {
          metrics: metricsOf(["activeUsers", "screenPageViews", "eventCount"]),
        })
        .catch(() => ({}) as GaReport),
    ]);
  } catch (e) {
    if (isAuthError(e)) throw e;
    notice = e instanceof Error ? e.message : String(e);
  }
  const series = dailyPointsFromGa(report, days);
  const liveRow = firstRow(live, ["activeUsers", "screenPageViews", "eventCount"]);
  const liveVisitors = liveRow["activeUsers"] ?? 0;
  const lastDay = [...series].reverse().find((p) => p.sessions > 0)?.day;
  const lastEventAt =
    liveVisitors > 0
      ? now.toISOString()
      : lastDay
        ? zonedToIso(
            Number(lastDay.slice(0, 4)),
            Number(lastDay.slice(5, 7)),
            Number(lastDay.slice(8, 10)),
            12,
            site.timezone,
          )
        : null;

  return {
    siteId: site.siteId,
    currency: site.currency,
    createdAt: site.createdAt,
    liveVisitors,
    views30min: liveRow["screenPageViews"] ?? 0,
    events30: liveRow["eventCount"] ?? 0,
    lastEventAt,
    expectedLive: expectedLiveFromDaily(series),
    series,
    ...(notice ? { notice } : {}),
  };
}

export async function gaPortfolio(
  run: GaRunner,
  sites: GaSite[],
  now = new Date(),
): Promise<PortfolioSite[]> {
  return Promise.all(sites.map((site) => portfolioForSite(run, site, now)));
}

export async function gaPortfolioRange(
  run: GaRunner,
  sites: GaSite[],
  from: string,
  to: string,
): Promise<PortfolioDaily[]> {
  const days = enumerateDates(from, to);
  return Promise.all(
    sites.map(async (site) => {
      const today = ymdInZone(new Date(), site.timezone);
      const end = to > today ? today : to;
      let report: GaReport = {};
      if (from <= end) {
        try {
          report = await run.report(site.propertyId, dailyRequest(from, end));
        } catch (e) {
          if (isAuthError(e)) throw e;
        }
      }
      return { siteId: site.siteId, series: dailyPointsFromGa(report, days) };
    }),
  );
}

// ------------------------------------------------------------------ revenue

const SUMMARY_METRICS = [
  "totalUsers",
  "sessions",
  "screenPageViews",
  "purchaseRevenue",
  "ecommercePurchases",
  "totalPurchasers",
  "bounceRate",
  "averageSessionDuration",
] as const;

const REVENUE_ROW_METRICS = [
  "totalUsers",
  "sessions",
  "ecommercePurchases",
  "purchaseRevenue",
  "totalPurchasers",
] as const;

export const REVENUE_DIMENSIONS = [
  "sources",
  "campaigns",
  "landings",
  "referrers",
  "countries",
  "devices",
] as const;
export type RevenueDimension = (typeof REVENUE_DIMENSIONS)[number];

/**
 * GA's attribution maps onto the app's two models: first-touch reads the
 * user's first acquisition, last-non-direct reads the session's own source
 * (GA's session source already credits the last non-direct click).
 */
export function revenueDimensionName(dimension: RevenueDimension, model: AttributionModel): string {
  const first = model === "first_touch";
  switch (dimension) {
    case "sources":
      return first ? "firstUserSource" : "sessionSource";
    case "campaigns":
      return first ? "firstUserCampaignName" : "sessionCampaignName";
    case "referrers":
      return first ? "firstUserSourceMedium" : "sessionSourceMedium";
    case "landings":
      return "landingPage";
    case "countries":
      return "country";
    case "devices":
      return "deviceCategory";
  }
}

type RawSummary = {
  revenueMinor: number;
  visitors: number;
  sessions: number;
  views: number;
  payers: number;
  purchases: number;
  bounced: number;
  durationTotal: number;
};

type RawRow = {
  key: string;
  visitors: number;
  sessions: number;
  purchases: number;
  revenueMinor: number;
  payers: number;
};

function rawSummary(m: Record<string, number>): RawSummary {
  const sessions = m["sessions"] ?? 0;
  return {
    revenueMinor: toMinor(m["purchaseRevenue"] ?? 0),
    visitors: m["totalUsers"] ?? 0,
    sessions,
    views: m["screenPageViews"] ?? 0,
    payers: m["totalPurchasers"] ?? 0,
    purchases: m["ecommercePurchases"] ?? 0,
    bounced: (m["bounceRate"] ?? 0) * sessions,
    durationTotal: (m["averageSessionDuration"] ?? 0) * sessions,
  };
}

function addRaw(a: RawSummary, b: RawSummary, withRevenue: boolean): RawSummary {
  return {
    revenueMinor: a.revenueMinor + (withRevenue ? b.revenueMinor : 0),
    visitors: a.visitors + b.visitors,
    sessions: a.sessions + b.sessions,
    views: a.views + b.views,
    payers: a.payers + (withRevenue ? b.payers : 0),
    purchases: a.purchases + (withRevenue ? b.purchases : 0),
    bounced: a.bounced + b.bounced,
    durationTotal: a.durationTotal + b.durationTotal,
  };
}

const EMPTY_RAW: RawSummary = {
  revenueMinor: 0,
  visitors: 0,
  sessions: 0,
  views: 0,
  payers: 0,
  purchases: 0,
  bounced: 0,
  durationTotal: 0,
};

export function summaryFromRaw(raw: RawSummary, currency: string, mixedCurrency: boolean): Summary {
  return {
    currency,
    mixedCurrency,
    revenueMinor: raw.revenueMinor,
    visitors: raw.visitors,
    sessions: raw.sessions,
    views: raw.views,
    payingCustomers: raw.payers,
    purchases: raw.purchases,
    rpvMinor: revenuePerVisitor(raw.revenueMinor, raw.visitors),
    conversionRate: conversionRate(raw.payers, raw.visitors),
    aovMinor: averageOrderValue(raw.revenueMinor, raw.purchases),
    ltvMinor: averageLtv(raw.revenueMinor, raw.payers),
    bounceRate: raw.sessions > 0 ? raw.bounced / raw.sessions : 0,
    avgDurationSeconds: raw.sessions > 0 ? raw.durationTotal / raw.sessions : 0,
  };
}

function rowsFromRaw(rows: RawRow[]): RevenueRow[] {
  return rows
    .map((r) => ({
      key: r.key,
      visitors: r.visitors,
      sessions: r.sessions,
      purchases: r.purchases,
      revenueMinor: r.revenueMinor,
      conversionRate: conversionRate(r.payers, r.visitors),
      rpvMinor: revenuePerVisitor(r.revenueMinor, r.visitors),
      ltvMinor: averageLtv(r.revenueMinor, r.payers),
    }))
    .sort((a, b) => b.revenueMinor - a.revenueMinor || b.visitors - a.visitors);
}

export type GaRevenue = {
  summary: Summary;
  previous: Summary;
  series: TrendPoint[];
  notices: DataNotice[];
} & Record<RevenueDimension, RevenueRow[]>;

type SiteRevenue = {
  currency: string;
  current: RawSummary;
  previous: RawSummary;
  series: Map<string, { revenueMinor: number; visitors: number; conversions: number }>;
  rows: Record<RevenueDimension, RawRow[]>;
};

async function revenueForSite(
  run: GaRunner,
  site: GaSite,
  scope: { from: string; to: string; model: AttributionModel },
  notices: Notices,
  granularity: Granularity,
): Promise<{ site: SiteRevenue; keys: string[] }> {
  const tz = site.timezone;
  const range = dateRangeFor(scope.from, scope.to, tz);
  const prev = shiftPeriod(scope, "previous");
  const prevRange = dateRangeFor(prev.from, prev.to, tz);
  const seriesDim = SERIES_DIMENSION[granularity];

  const [cur, before, seriesReport, ...dimReports] = await Promise.all([
    attempt(notices, () =>
      run.report(site.propertyId, { dateRanges: [range], metrics: metricsOf(SUMMARY_METRICS) }),
    ),
    attempt(notices, () =>
      run.report(site.propertyId, { dateRanges: [prevRange], metrics: metricsOf(SUMMARY_METRICS) }),
    ),
    attempt(notices, () =>
      run.report(site.propertyId, {
        dateRanges: [range],
        dimensions: [{ name: seriesDim }],
        metrics: metricsOf(["purchaseRevenue", "totalUsers", "ecommercePurchases"]),
        orderBys: [{ dimension: { dimensionName: seriesDim } }],
        limit: 10_000,
      }),
    ),
    ...REVENUE_DIMENSIONS.map((d) =>
      attempt(notices, () =>
        run.report(site.propertyId, {
          dateRanges: [range],
          dimensions: [{ name: revenueDimensionName(d, scope.model) }],
          metrics: metricsOf(REVENUE_ROW_METRICS),
          orderBys: [
            { metric: { metricName: "purchaseRevenue" }, desc: true },
            { metric: { metricName: "totalUsers" }, desc: true },
          ],
          limit: 12,
        }),
      ),
    ),
  ]);

  noteThresholding(notices, cur);
  const seriesRows = new Map(
    parseRows(seriesReport, ["purchaseRevenue", "totalUsers", "ecommercePurchases"]).map((r) => [
      r.dims[0]!,
      r.m,
    ]),
  );
  let keys = bucketKeys(range, granularity);
  if (granularity === "hour") {
    const from = new Date(scope.from).getTime() - 3_600_000;
    const to = Math.min(new Date(scope.to).getTime(), Date.now());
    keys = keys.filter((k) => {
      const t = new Date(bucketToIso(k, granularity, tz)).getTime();
      return t >= from && t <= to;
    });
  }
  const series = new Map<string, { revenueMinor: number; visitors: number; conversions: number }>();
  for (const key of keys) {
    const m = seriesRows.get(key);
    series.set(bucketToIso(key, granularity, tz), {
      revenueMinor: toMinor(m?.["purchaseRevenue"] ?? 0),
      visitors: m?.["totalUsers"] ?? 0,
      conversions: m?.["ecommercePurchases"] ?? 0,
    });
  }

  const rows = Object.fromEntries(
    REVENUE_DIMENSIONS.map((d, i) => [
      d,
      parseRows(dimReports[i] ?? {}, REVENUE_ROW_METRICS).map((r) => ({
        key: r.dims[0] || "(not set)",
        visitors: r.m["totalUsers"] ?? 0,
        sessions: r.m["sessions"] ?? 0,
        purchases: r.m["ecommercePurchases"] ?? 0,
        revenueMinor: toMinor(r.m["purchaseRevenue"] ?? 0),
        payers: r.m["totalPurchasers"] ?? 0,
      })),
    ]),
  ) as Record<RevenueDimension, RawRow[]>;

  return {
    site: {
      currency: site.currency,
      current: rawSummary(firstRow(cur, SUMMARY_METRICS)),
      previous: rawSummary(firstRow(before, SUMMARY_METRICS)),
      series,
      rows,
    },
    keys,
  };
}

function mergeRawRows(lists: RawRow[][]): RawRow[] {
  const map = new Map<string, RawRow>();
  for (const r of lists.flat()) {
    const cur = map.get(r.key) ?? {
      key: r.key,
      visitors: 0,
      sessions: 0,
      purchases: 0,
      revenueMinor: 0,
      payers: 0,
    };
    cur.visitors += r.visitors;
    cur.sessions += r.sessions;
    cur.purchases += r.purchases;
    cur.revenueMinor += r.revenueMinor;
    cur.payers += r.payers;
    map.set(r.key, cur);
  }
  return Array.from(map.values());
}

export async function gaRevenue(
  run: GaRunner,
  sites: GaSite[],
  scope: { from: string; to: string; model: AttributionModel },
): Promise<GaRevenue> {
  const notices = new Notices();
  const spanHours = (new Date(scope.to).getTime() - new Date(scope.from).getTime()) / 3_600_000;
  const granularity: Granularity = spanHours <= 48 ? "hour" : "day";
  const results = await Promise.all(
    sites.map((site) => revenueForSite(run, site, scope, notices, granularity)),
  );

  // Amounts are never blended across currencies: the first site's currency
  // wins and other-currency revenue is left out (and flagged).
  const currency = results[0]?.site.currency ?? "USD";
  const mixedCurrency = results.some((r) => r.site.currency !== currency);
  let current = EMPTY_RAW;
  let previous = EMPTY_RAW;
  const series = new Map<string, TrendPoint>();
  for (const { site } of results) {
    const same = site.currency === currency;
    current = addRaw(current, site.current, same);
    previous = addRaw(previous, site.previous, same);
    for (const [bucket, p] of site.series) {
      const cur = series.get(bucket) ?? { bucket, revenueMinor: 0, visitors: 0, conversions: 0 };
      cur.visitors += p.visitors;
      if (same) {
        cur.revenueMinor += p.revenueMinor;
        cur.conversions += p.conversions;
      }
      series.set(bucket, cur);
    }
  }

  const rows = Object.fromEntries(
    REVENUE_DIMENSIONS.map((d) => [
      d,
      rowsFromRaw(
        mergeRawRows(
          results.map(({ site }) =>
            site.currency === currency
              ? site.rows[d]
              : site.rows[d].map((r) => ({ ...r, revenueMinor: 0, purchases: 0, payers: 0 })),
          ),
        ),
      ).slice(0, 12),
    ]),
  ) as Record<RevenueDimension, RevenueRow[]>;

  if (current.revenueMinor === 0 && current.purchases === 0 && current.visitors > 0) {
    notices.add({
      kind: "info",
      message:
        'No purchases were reported to Google Analytics in this period. Revenue figures need the site to send GA4 ecommerce "purchase" events.',
    });
  }

  return {
    summary: summaryFromRaw(current, currency, mixedCurrency),
    previous: summaryFromRaw(previous, currency, mixedCurrency),
    series: Array.from(series.values()).sort((a, b) => a.bucket.localeCompare(b.bucket)),
    ...rows,
    notices: notices.all,
  };
}

export function emptyRevenue(currency: string, notices: DataNotice[]): GaRevenue {
  const summary = summaryFromRaw(EMPTY_RAW, currency, false);
  return {
    summary,
    previous: summary,
    series: [],
    sources: [],
    campaigns: [],
    landings: [],
    referrers: [],
    countries: [],
    devices: [],
    notices,
  };
}

// -------------------------------------------------------------------- goals

export type GaGoal = {
  name: string;
  completions: number;
  visitors: number;
  conversionRate: number;
};

/** GA4 key events stand in for the tracker's goals. */
export async function gaGoals(
  run: GaRunner,
  sites: GaSite[],
  scope: { from: string; to: string },
): Promise<GaGoal[]> {
  const perSite = await Promise.all(
    sites.map(async (site) => {
      const range = dateRangeFor(scope.from, scope.to, site.timezone);
      const [events, totals] = await Promise.all([
        run
          .report(site.propertyId, {
            dateRanges: [range],
            dimensions: [{ name: "eventName" }],
            metrics: metricsOf(["keyEvents", "totalUsers"]),
            orderBys: [{ metric: { metricName: "keyEvents" }, desc: true }],
            limit: 25,
          })
          .catch((e: unknown) => {
            if (isAuthError(e)) throw e;
            return {} as GaReport;
          }),
        run
          .report(site.propertyId, { dateRanges: [range], metrics: metricsOf(["totalUsers"]) })
          .catch(() => ({}) as GaReport),
      ]);
      return {
        users: firstRow(totals, ["totalUsers"])["totalUsers"] ?? 0,
        rows: parseRows(events, ["keyEvents", "totalUsers"]).filter(
          (r) => (r.m["keyEvents"] ?? 0) > 0,
        ),
      };
    }),
  );
  const allUsers = perSite.reduce((n, s) => n + s.users, 0);
  const map = new Map<string, { completions: number; visitors: number }>();
  for (const row of perSite.flatMap((s) => s.rows)) {
    const name = row.dims[0] || "(not set)";
    const cur = map.get(name) ?? { completions: 0, visitors: 0 };
    cur.completions += row.m["keyEvents"] ?? 0;
    cur.visitors += row.m["totalUsers"] ?? 0;
    map.set(name, cur);
  }
  return Array.from(map, ([name, v]) => ({
    name,
    completions: v.completions,
    visitors: v.visitors,
    conversionRate: allUsers > 0 ? v.visitors / allUsers : 0,
  })).sort((a, b) => b.completions - a.completions);
}

/** A runner that returns nothing: used to zero-fill when Google isn't connected. */
export const EMPTY_RUNNER: GaRunner = {
  report: async () => ({}),
  realtime: async () => ({}),
};
