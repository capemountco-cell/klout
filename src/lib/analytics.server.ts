/**
 * Server-only analytics aggregation. All queries run through the caller's
 * RLS-scoped Supabase client, so a user can only ever read their own sites.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/lib/supabase/types";
import {
  averageLtv,
  averageOrderValue,
  bounceRate,
  computeFunnel,
  conversionRate,
  deltaPct,
  makeStepMatcher,
  revenuePerVisitor,
  type AttributionModel,
  type StepOperator,
} from "./metrics";


type DB = SupabaseClient<Database>;

export type Scope = {
  siteIds: string[];
  from: string;
  to: string;
  model: AttributionModel;
};

const MAX_ROWS = 8000;
/**
 * PostgREST caps a single response (Supabase's `db-max-rows`), so a bare
 * `.limit(8000)` quietly came back with far fewer rows on busy sites and every
 * revenue total, visitor count and rate was computed from that slice. Reading
 * in explicit ranges is the only way to know we actually have the window.
 */
const PAGE_SIZE = 1000;

async function fetchAllRows<T>(
  build: () => {
    range: (from: number, to: number) => PromiseLike<{ data: T[] | null }>;
  },
  max = MAX_ROWS,
): Promise<T[]> {
  const rows: T[] = [];
  for (let offset = 0; offset < max; offset += PAGE_SIZE) {
    const size = Math.min(PAGE_SIZE, max - offset);
    const { data } = await build().range(offset, offset + size - 1);
    const page = data ?? [];
    rows.push(...page);
    if (page.length < size) break;
  }
  return rows;
}

export type PurchaseRow = {
  amount_minor: number;
  currency: string;
  occurred_at: string;
  site_id: string;
  customer_id: string | null;
  visitor_id: string | null;
  landing_path: string | null;
  first_source: string | null;
  first_medium: string | null;
  first_campaign: string | null;
  last_source: string | null;
  last_medium: string | null;
  last_campaign: string | null;
};

export type SessionRow = {
  id: string;
  site_id: string;
  visitor_id: string;
  started_at: string;
  landing_path: string | null;
  source: string | null;
  medium: string | null;
  campaign: string | null;
  referrer: string | null;
  country: string | null;
  device: string | null;
  view_count: number;
  duration_seconds: number;
};

export function attributedSource(p: PurchaseRow, model: AttributionModel): string {
  const value = model === "first_touch" ? p.first_source : (p.last_source ?? p.first_source);
  return value || "direct";
}

export function attributedCampaign(p: PurchaseRow, model: AttributionModel): string {
  const value = model === "first_touch" ? p.first_campaign : (p.last_campaign ?? p.first_campaign);
  return value || "(none)";
}

export async function fetchPurchases(db: DB, scope: Scope): Promise<PurchaseRow[]> {
  return fetchAllRows<PurchaseRow>(() =>
    db
      .from("klout_purchases")
      .select(
        "amount_minor, currency, occurred_at, site_id, customer_id, visitor_id, landing_path, first_source, first_medium, first_campaign, last_source, last_medium, last_campaign",
      )
      .in("site_id", scope.siteIds)
      .gte("occurred_at", scope.from)
      .lte("occurred_at", scope.to)
      // `id` breaks ties: rows sharing a timestamp can otherwise land in two
      // pages or none at all, double-counting or losing revenue.
      .order("occurred_at", { ascending: false })
      .order("id", { ascending: false }),
  );
}

export async function fetchSessions(db: DB, scope: Scope): Promise<SessionRow[]> {
  return fetchAllRows<SessionRow>(() =>
    db
      .from("klout_sessions")
      .select(
        "id, site_id, visitor_id, started_at, landing_path, source, medium, campaign, referrer, country, device, view_count, duration_seconds",
      )
      .in("site_id", scope.siteIds)
      .gte("started_at", scope.from)
      .lte("started_at", scope.to)
      .order("started_at", { ascending: false })
      .order("id", { ascending: false }),
  );
}

export type Summary = {
  currency: string;
  mixedCurrency: boolean;
  revenueMinor: number;
  visitors: number;
  sessions: number;
  views: number;
  payingCustomers: number;
  purchases: number;
  rpvMinor: number;
  conversionRate: number;
  aovMinor: number;
  ltvMinor: number;
  bounceRate: number;
  avgDurationSeconds: number;
};

export function summarize(purchases: PurchaseRow[], sessions: SessionRow[]): Summary {
  const currencies = Array.from(new Set(purchases.map((p) => p.currency)));
  const currency = currencies[0] ?? "USD";
  const usable = purchases.filter((p) => p.currency === currency);
  const revenueMinor = usable.reduce((n, p) => n + Number(p.amount_minor), 0);
  const visitors = new Set(sessions.map((s) => s.visitor_id)).size;
  const views = sessions.reduce((n, s) => n + s.view_count, 0);
  const payingCustomers = new Set(
    usable.map((p) => p.customer_id ?? p.visitor_id ?? Math.random().toString()),
  ).size;
  const bounced = sessions.filter((s) => s.view_count <= 1).length;

  return {
    currency,
    mixedCurrency: currencies.length > 1,
    revenueMinor,
    visitors,
    sessions: sessions.length,
    views,
    payingCustomers,
    purchases: usable.length,
    rpvMinor: revenuePerVisitor(revenueMinor, visitors),
    conversionRate: conversionRate(payingCustomers, visitors),
    aovMinor: averageOrderValue(revenueMinor, usable.length),
    ltvMinor: averageLtv(revenueMinor, payingCustomers),
    bounceRate: bounceRate(bounced, sessions.length),
    avgDurationSeconds:
      sessions.length > 0
        ? sessions.reduce((n, s) => n + s.duration_seconds, 0) / sessions.length
        : 0,
  };
}

export type BreakdownRow = {
  key: string;
  visitors: number;
  sessions: number;
  purchases: number;
  revenueMinor: number;
  conversionRate: number;
  rpvMinor: number;
  ltvMinor: number;
};

export type Dimension = "source" | "campaign" | "referrer" | "landing" | "country" | "device";

function sessionKeyFor(s: SessionRow, dimension: Dimension): string {
  switch (dimension) {
    case "source":
      return s.source || "direct";
    case "campaign":
      return s.campaign || "(none)";
    case "referrer":
      return s.referrer ? safeHost(s.referrer) : "(direct)";
    case "landing":
      return s.landing_path || "/";
    case "country":
      return s.country || "(unknown)";
    case "device":
      return s.device || "(unknown)";
  }
}

function purchaseKeyFor(p: PurchaseRow, dimension: Dimension, model: AttributionModel): string {
  switch (dimension) {
    case "source":
      return attributedSource(p, model);
    case "campaign":
      return attributedCampaign(p, model);
    case "landing":
      return p.landing_path || "/";
    default:
      return "";
  }
}

function safeHost(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url.slice(0, 60);
  }
}

export function breakdown(
  dimension: Dimension,
  purchases: PurchaseRow[],
  sessions: SessionRow[],
  model: AttributionModel,
): BreakdownRow[] {
  const map = new Map<
    string,
    { visitors: Set<string>; sessions: number; purchases: number; revenue: number; customers: Set<string> }
  >();
  const ensure = (key: string) => {
    let row = map.get(key);
    if (!row) {
      row = { visitors: new Set(), sessions: 0, purchases: 0, revenue: 0, customers: new Set() };
      map.set(key, row);
    }
    return row;
  };

  for (const s of sessions) {
    const row = ensure(sessionKeyFor(s, dimension));
    row.visitors.add(s.visitor_id);
    row.sessions += 1;
  }

  const attributable = dimension === "source" || dimension === "campaign" || dimension === "landing";
  if (attributable) {
    for (const p of purchases) {
      const row = ensure(purchaseKeyFor(p, dimension, model));
      row.purchases += 1;
      row.revenue += Number(p.amount_minor);
      row.customers.add(p.customer_id ?? p.visitor_id ?? `${row.purchases}`);
    }
  } else {
    // country / device / referrer: attribute through the session's visitor.
    const visitorToKey = new Map<string, string>();
    for (const s of sessions) visitorToKey.set(s.visitor_id, sessionKeyFor(s, dimension));
    for (const p of purchases) {
      const key = p.visitor_id ? visitorToKey.get(p.visitor_id) : undefined;
      if (!key) continue;
      const row = ensure(key);
      row.purchases += 1;
      row.revenue += Number(p.amount_minor);
      row.customers.add(p.customer_id ?? p.visitor_id ?? `${row.purchases}`);
    }
  }

  return Array.from(map.entries())
    .map(([key, v]) => ({
      key,
      visitors: v.visitors.size,
      sessions: v.sessions,
      purchases: v.purchases,
      revenueMinor: v.revenue,
      conversionRate: conversionRate(v.customers.size, v.visitors.size),
      rpvMinor: revenuePerVisitor(v.revenue, v.visitors.size),
      ltvMinor: averageLtv(v.revenue, v.customers.size),
    }))
    .sort((a, b) => b.revenueMinor - a.revenueMinor || b.visitors - a.visitors);
}

export type SeriesPoint = { bucket: string; revenueMinor: number; visitors: number; conversions: number };

export function timeseries(
  purchases: PurchaseRow[],
  sessions: SessionRow[],
  from: string,
  to: string,
): SeriesPoint[] {
  const start = new Date(from).getTime();
  const end = new Date(to).getTime();
  const spanHours = (end - start) / 3_600_000;
  const bucketMs = spanHours <= 48 ? 3_600_000 : 86_400_000;
  const buckets = new Map<number, SeriesPoint & { visitorSet: Set<string> }>();

  for (let t = Math.floor(start / bucketMs) * bucketMs; t <= end; t += bucketMs) {
    buckets.set(t, {
      bucket: new Date(t).toISOString(),
      revenueMinor: 0,
      visitors: 0,
      conversions: 0,
      visitorSet: new Set(),
    });
  }
  const slot = (iso: string) => {
    const t = Math.floor(new Date(iso).getTime() / bucketMs) * bucketMs;
    return buckets.get(t);
  };
  for (const s of sessions) slot(s.started_at)?.visitorSet.add(s.visitor_id);
  for (const p of purchases) {
    const b = slot(p.occurred_at);
    if (!b) continue;
    b.revenueMinor += Number(p.amount_minor);
    b.conversions += 1;
  }
  return Array.from(buckets.values()).map(({ visitorSet, ...rest }) => ({
    ...rest,
    visitors: visitorSet.size,
  }));
}

export function comparePeriod(scope: Scope): Scope {
  const from = new Date(scope.from).getTime();
  const to = new Date(scope.to).getTime();
  const span = to - from;
  return {
    ...scope,
    from: new Date(from - span).toISOString(),
    to: new Date(from).toISOString(),
  };
}

export type Deltas = Record<"revenue" | "visitors" | "customers" | "rpv" | "conversion" | "aov", number | null>;

export function deltas(current: Summary, previous: Summary): Deltas {
  return {
    revenue: deltaPct(current.revenueMinor, previous.revenueMinor),
    visitors: deltaPct(current.visitors, previous.visitors),
    customers: deltaPct(current.payingCustomers, previous.payingCustomers),
    rpv: deltaPct(current.rpvMinor, previous.rpvMinor),
    conversion: deltaPct(current.conversionRate, previous.conversionRate),
    aov: deltaPct(current.aovMinor, previous.aovMinor),
  };
}

// ------------------------------------------------------------------ funnels

export async function runFunnel(db: DB, funnelId: string, scope: Scope) {
  const { data: funnel } = await db
    .from("klout_funnels")
    .select("id, name, site_id, funnel_steps:klout_funnel_steps(id, position, kind, operator, value, label)")
    .eq("id", funnelId)
    .maybeSingle();
  if (!funnel) return null;

  const steps = (funnel.funnel_steps ?? [])
    .slice()
    .sort((a, b) => a.position - b.position)
    .map((s) => ({
      id: s.id,
      position: s.position,
      label: s.label ?? s.value,
      kind: s.kind,
      operator: (s.operator ?? "equals") as StepOperator,
      value: s.value,
      matcher: makeStepMatcher(
        s.kind === "event" ? "event" : "path",
        (s.operator ?? "equals") as StepOperator,
        s.value,
      ),
    }));


  const { data: events } = await db
    .from("klout_events")
    .select("visitor_id, path, name, occurred_at")
    .eq("site_id", funnel.site_id)
    .gte("occurred_at", scope.from)
    .lte("occurred_at", scope.to)
    .order("occurred_at", { ascending: true })
    .limit(MAX_ROWS * 2);

  const trails = new Map<string, { path: string; event: string | null; at: number }[]>();
  for (const e of events ?? []) {
    if (!e.visitor_id) continue;
    const trail = trails.get(e.visitor_id) ?? [];
    trail.push({ path: e.path ?? "", event: e.name, at: new Date(e.occurred_at).getTime() });
    trails.set(e.visitor_id, trail);
  }

  // Walk each visitor through the ordered steps so we can also report how long
  // a completion takes and which devices / sources actually finish.
  const entrants: string[] = [];
  const completers: string[] = [];
  const completionTimes: number[] = [];
  for (const [visitorId, trail] of trails) {
    const sorted = [...trail].sort((a, b) => a.at - b.at);
    let cursor = 0;
    let firstAt = 0;
    let lastAt = 0;
    let reached = 0;
    for (const step of steps) {
      let matchedAt = -1;
      for (let i = cursor; i < sorted.length; i++) {
        const hit = sorted[i]!;
        if (step.matcher(hit.path, hit.event)) {
          matchedAt = i;
          break;
        }
      }
      if (matchedAt === -1) break;
      if (reached === 0) firstAt = sorted[matchedAt]!.at;
      lastAt = sorted[matchedAt]!.at;
      reached += 1;
      cursor = matchedAt + 1;
    }
    if (reached > 0) entrants.push(visitorId);
    if (reached === steps.length && steps.length > 0) {
      completers.push(visitorId);
      completionTimes.push(Math.max(0, Math.round((lastAt - firstAt) / 1000)));
    }
  }

  const medianCompletionSeconds = median(completionTimes);

  const { data: visitorRows } = await db
    .from("klout_visitors")
    .select("id, device, last_source, first_source")
    .in("id", entrants.slice(0, 1000));

  const splitBy = (pick: (v: { device: string | null; source: string | null }) => string) => {
    const enteredMap = new Map<string, number>();
    const doneMap = new Map<string, number>();
    const completerSet = new Set(completers);
    for (const v of visitorRows ?? []) {
      const key = pick({
        device: v.device,
        source:
          scope.model === "first_touch"
            ? (v.first_source ?? v.last_source)
            : (v.last_source ?? v.first_source),
      });
      enteredMap.set(key, (enteredMap.get(key) ?? 0) + 1);
      if (completerSet.has(v.id)) doneMap.set(key, (doneMap.get(key) ?? 0) + 1);
    }
    return Array.from(enteredMap.entries())
      .map(([key, entered]) => ({
        key,
        entered,
        completed: doneMap.get(key) ?? 0,
        conversionRate: entered > 0 ? (doneMap.get(key) ?? 0) / entered : 0,
      }))
      .sort((a, b) => b.entered - a.entered)
      .slice(0, 6);
  };

  return {
    id: funnel.id,
    name: funnel.name,
    siteId: funnel.site_id,
    steps: computeFunnel(steps, Array.from(trails.values())),
    medianCompletionSeconds,
    byDevice: splitBy((v) => v.device || "(unknown)"),
    bySource: splitBy((v) => v.source || "direct"),
  };
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? Math.round((sorted[mid - 1]! + sorted[mid]!) / 2) : sorted[mid]!;
}


// ------------------------------------------------------------------ journeys

export type JourneyEvent = {
  kind: "pageview" | "custom" | "identify" | "purchase";
  label: string;
  detail: string | null;
  at: string;
  amountMinor?: number;
  currency?: string;
};

export type Journey = {
  visitorId: string;
  anonId: string;
  customer: string | null;
  firstSource: string | null;
  lastSource: string | null;
  firstSeenAt: string;
  lastSeenAt: string;
  device: string | null;
  country: string | null;
  revenueMinor: number;
  currency: string;
  events: JourneyEvent[];
};

export async function listJourneys(db: DB, scope: Scope, onlyBuyers: boolean) {
  const { data: visitors } = await db
    .from("klout_visitors")
    .select(
      "id, anon_id, first_source, last_source, first_seen_at, last_seen_at, device, country, site_id",
    )
    .in("site_id", scope.siteIds)
    .gte("last_seen_at", scope.from)
    .lte("last_seen_at", scope.to)
    .order("last_seen_at", { ascending: false })
    .limit(onlyBuyers ? 400 : 60);
  if (!visitors?.length) return [] as Journey[];

  const ids = visitors.map((v) => v.id);
  const [{ data: purchases }, { data: customers }] = await Promise.all([
    db
      .from("klout_purchases")
      .select("visitor_id, amount_minor, currency, occurred_at, external_order_id")
      .in("visitor_id", ids),
    db.from("klout_customers").select("visitor_id, external_id").in("visitor_id", ids),
  ]);

  const buyerIds = new Set((purchases ?? []).map((p) => p.visitor_id).filter(Boolean) as string[]);
  const selected = (onlyBuyers ? visitors.filter((v) => buyerIds.has(v.id)) : visitors).slice(0, 40);
  if (!selected.length) return [] as Journey[];

  const { data: events } = await db
    .from("klout_events")
    .select("visitor_id, type, name, path, occurred_at")
    .in(
      "visitor_id",
      selected.map((v) => v.id),
    )
    .order("occurred_at", { ascending: true })
    .limit(4000);

  const customerByVisitor = new Map(
    (customers ?? []).map((c) => [c.visitor_id as string, c.external_id]),
  );

  return selected.map((v) => {
    const own: JourneyEvent[] = (events ?? [])
      .filter((e) => e.visitor_id === v.id)
      .map((e) => ({
        kind: e.type as JourneyEvent["kind"],
        label: e.type === "pageview" ? (e.path ?? "/") : (e.name ?? e.type),
        detail: e.type === "pageview" ? null : (e.path ?? null),
        at: e.occurred_at,
      }));
    const buys = (purchases ?? []).filter((p) => p.visitor_id === v.id);
    for (const p of buys) {
      own.push({
        kind: "purchase",
        label: `Purchase ${p.external_order_id}`,
        detail: null,
        at: p.occurred_at,
        amountMinor: Number(p.amount_minor),
        currency: p.currency,
      });
    }
    own.sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime());
    return {
      visitorId: v.id,
      anonId: v.anon_id,
      customer: customerByVisitor.get(v.id) ?? null,
      firstSource: v.first_source,
      lastSource: v.last_source,
      firstSeenAt: v.first_seen_at,
      lastSeenAt: v.last_seen_at,
      device: v.device,
      country: v.country,
      revenueMinor: buys.reduce((n, p) => n + Number(p.amount_minor), 0),
      currency: buys[0]?.currency ?? "USD",
      events: own,
    } satisfies Journey;
  });
}

// ------------------------------------------------------------------ insights

export type Insight = {
  id: string;
  severity: "opportunity" | "risk" | "info";
  impactMinor: number;
  title: string;
  body: string;
  action: string;
};

/**
 * Deterministic, revenue-ranked insights. Every insight quantifies impact in
 * money so the list can be sorted by what it is worth, not by novelty.
 */
export function buildInsights(
  current: Summary,
  previous: Summary,
  sources: BreakdownRow[],
  landings: BreakdownRow[],
): Insight[] {
  const out: Insight[] = [];
  const siteRpv = current.rpvMinor;

  const revenueDelta = current.revenueMinor - previous.revenueMinor;
  if (previous.revenueMinor > 0 && Math.abs(revenueDelta) / previous.revenueMinor > 0.1) {
    out.push({
      id: "revenue-trend",
      severity: revenueDelta >= 0 ? "opportunity" : "risk",
      impactMinor: Math.abs(revenueDelta),
      title: revenueDelta >= 0 ? "Revenue is climbing" : "Revenue is slipping",
      body: `Revenue moved ${formatSigned(revenueDelta)} versus the previous period of equal length, on ${current.visitors.toLocaleString()} visitors.`,
      action: revenueDelta >= 0 ? "Double down on the channels below." : "Check the losing channels first.",
    });
  }

  const meaningful = sources.filter((s) => s.visitors >= 30);
  const best = meaningful.filter((s) => s.rpvMinor > siteRpv).sort((a, b) => b.rpvMinor - a.rpvMinor)[0];
  if (best && siteRpv > 0) {
    const upside = Math.round((best.rpvMinor - siteRpv) * best.visitors);
    out.push({
      id: `scale-${best.key}`,
      severity: "opportunity",
      impactMinor: upside,
      title: `${best.key} converts above average`,
      body: `${best.key} earns ${(best.rpvMinor / Math.max(siteRpv, 1)).toFixed(1)}x the site's revenue per visitor at ${best.visitors.toLocaleString()} visitors.`,
      action: "Shift budget or effort toward this channel.",
    });
  }

  const worst = meaningful
    .filter((s) => s.visitors >= 100 && s.rpvMinor < siteRpv * 0.4)
    .sort((a, b) => b.visitors - a.visitors)[0];
  if (worst) {
    out.push({
      id: `leak-${worst.key}`,
      severity: "risk",
      impactMinor: Math.round((siteRpv - worst.rpvMinor) * worst.visitors),
      title: `${worst.key} is sending low-value traffic`,
      body: `${worst.visitors.toLocaleString()} visitors from ${worst.key} convert well below site average.`,
      action: "Review the landing experience or pause the spend.",
    });
  }

  const landing = landings
    .filter((l) => l.visitors >= 50 && l.rpvMinor < siteRpv * 0.5)
    .sort((a, b) => b.visitors - a.visitors)[0];
  if (landing) {
    out.push({
      id: `landing-${landing.key}`,
      severity: "opportunity",
      impactMinor: Math.round((siteRpv - landing.rpvMinor) * landing.visitors),
      title: `${landing.key} underperforms as an entry page`,
      body: `${landing.visitors.toLocaleString()} visitors land here but generate far less revenue per visitor than the site average.`,
      action: "Tighten the offer and the primary call to action on this page.",
    });
  }

  if (current.bounceRate > 0.6 && current.sessions >= 100) {
    out.push({
      id: "bounce",
      severity: "risk",
      impactMinor: Math.round(current.bounceRate * current.sessions * siteRpv * 0.1),
      title: "Most sessions end on the first page",
      body: `${(current.bounceRate * 100).toFixed(0)}% of sessions view a single page.`,
      action: "Add a next step to your highest-traffic entry pages.",
    });
  }

  if (out.length === 0) {
    out.push({
      id: "steady",
      severity: "info",
      impactMinor: 0,
      title: "Nothing urgent",
      body: "Revenue, traffic, and conversion are all within normal range for this period.",
      action: "Widen the date range to spot slower trends.",
    });
  }

  return out.sort((a, b) => b.impactMinor - a.impactMinor);
}

function formatSigned(minor: number): string {
  const sign = minor >= 0 ? "+" : "-";
  return `${sign}$${(Math.abs(minor) / 100).toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
}

// ------------------------------------------------------------------ realtime

export async function realtimeSnapshot(db: DB, siteIds: string[]) {
  const since = new Date(Date.now() - 30 * 60_000).toISOString();
  const [{ data: events }, { data: purchases }] = await Promise.all([
    db
      .from("klout_events")
      .select("visitor_id, path, name, type, occurred_at, site_id")
      .in("site_id", siteIds)
      .gte("occurred_at", since)
      .order("occurred_at", { ascending: false })
      .limit(300),
    db
      .from("klout_purchases")
      .select("amount_minor, currency, occurred_at, external_order_id, site_id")
      .in("site_id", siteIds)
      .gte("occurred_at", since)
      .order("occurred_at", { ascending: false })
      .limit(30),
  ]);

  const fiveMinAgo = Date.now() - 5 * 60_000;
  const active = new Set(
    (events ?? [])
      .filter((e) => new Date(e.occurred_at).getTime() >= fiveMinAgo)
      .map((e) => e.visitor_id),
  ).size;

  const pages = new Map<string, number>();
  for (const e of events ?? []) {
    if (e.type !== "pageview") continue;
    const key = e.path ?? "/";
    pages.set(key, (pages.get(key) ?? 0) + 1);
  }

  return {
    activeVisitors: active,
    viewsLast30Min: (events ?? []).filter((e) => e.type === "pageview").length,
    revenueMinor: (purchases ?? []).reduce((n, p) => n + Number(p.amount_minor), 0),
    currency: purchases?.[0]?.currency ?? "USD",
    topPages: Array.from(pages.entries())
      .map(([path, views]) => ({ path, views }))
      .sort((a, b) => b.views - a.views)
      .slice(0, 6),
    feed: (events ?? []).slice(0, 25).map((e) => ({
      label: e.type === "pageview" ? (e.path ?? "/") : (e.name ?? e.type),
      type: e.type,
      at: e.occurred_at,
    })),
    purchases: (purchases ?? []).map((p) => ({
      orderId: p.external_order_id,
      amountMinor: Number(p.amount_minor),
      currency: p.currency,
      at: p.occurred_at,
    })),
  };
}

// --------------------------------------------------------------------- goals

function matches(operator: string, haystack: string, needle: string): boolean {
  if (operator === "contains") return haystack.includes(needle);
  if (operator === "starts_with") return haystack.startsWith(needle);
  return haystack === needle;
}

export type GoalResult = {
  id: string;
  name: string;
  siteId: string;
  completions: number;
  visitors: number;
  conversionRate: number;
};

/** Count goal completions (and converting visitors) inside the scope window. */
export async function runGoals(db: DB, scope: Scope): Promise<GoalResult[]> {
  const { data: goals } = await db
    .from("klout_goals")
    .select("id, name, site_id, goal_rules:klout_goal_rules(match_type, operator, value)")
    .in("site_id", scope.siteIds);
  if (!goals || goals.length === 0) return [];

  const { data: events } = await db
    .from("klout_events")
    .select("visitor_id, site_id, type, path, name, occurred_at")
    .in("site_id", scope.siteIds)
    .gte("occurred_at", scope.from)
    .lte("occurred_at", scope.to)
    .limit(MAX_ROWS * 2);

  const allVisitors = new Set((events ?? []).map((e) => e.visitor_id).filter(Boolean));

  return goals.map((goal) => {
    const rules = goal.goal_rules ?? [];
    let completions = 0;
    const converted = new Set<string>();
    for (const e of events ?? []) {
      if (e.site_id !== goal.site_id) continue;
      const hit = rules.some((r) =>
        r.match_type === "event"
          ? matches(r.operator, e.name ?? "", r.value)
          : matches(r.operator, e.path ?? "", r.value),
      );
      if (!hit) continue;
      completions += 1;
      if (e.visitor_id) converted.add(e.visitor_id);
    }
    return {
      id: goal.id,
      name: goal.name,
      siteId: goal.site_id,
      completions,
      visitors: converted.size,
      conversionRate: allVisitors.size > 0 ? converted.size / allVisitors.size : 0,
    };
  });
}
