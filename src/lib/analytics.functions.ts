import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

import type { DataNotice, DataSource } from "./data-source";

const scopeSchema = z.object({
  siteIds: z.array(z.string().uuid()).min(1).max(50),
  from: z.string().datetime(),
  to: z.string().datetime(),
  model: z.enum(["first_touch", "last_non_direct"]),
});

export const getDashboard = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => scopeSchema.parse(input))
  .handler(async ({ data, context }) => {
    const a = await import("./analytics.server");
    const src = await import("./sources.server");
    const split = await src.splitSites(context.supabase, data.siteIds);

    if (split.ga.length > 0) {
      const g = await import("./ga4-reports.server");
      const extra = split.legacy.length > 0 ? [src.legacyExcludedNotice(split.legacy.length)] : [];
      const r = await src.withGa(
        split.ga,
        (run) => g.gaRevenue(run, split.ga, data),
        (notice) => g.emptyRevenue(split.currency, [notice]),
      );
      return {
        summary: r.summary,
        previous: r.previous,
        deltas: a.deltas(r.summary, r.previous),
        series: r.series,
        sources: r.sources,
        campaigns: r.campaigns,
        landings: r.landings,
        referrers: r.referrers,
        countries: r.countries,
        devices: r.devices,
        insights: a.buildInsights(r.summary, r.previous, r.sources, r.landings),
        source: "ga4" as DataSource,
        notices: [...extra, ...r.notices],
      };
    }

    const previousScope = a.comparePeriod(data);
    const [purchases, sessions, prevPurchases, prevSessions] = await Promise.all([
      a.fetchPurchases(context.supabase, data),
      a.fetchSessions(context.supabase, data),
      a.fetchPurchases(context.supabase, previousScope),
      a.fetchSessions(context.supabase, previousScope),
    ]);

    const summary = a.summarize(purchases, sessions);
    const previous = a.summarize(prevPurchases, prevSessions);
    const sources = a.breakdown("source", purchases, sessions, data.model);
    const landings = a.breakdown("landing", purchases, sessions, data.model);

    return {
      summary,
      previous,
      deltas: a.deltas(summary, previous),
      series: a.timeseries(purchases, sessions, data.from, data.to),
      sources: sources.slice(0, 12),
      campaigns: a.breakdown("campaign", purchases, sessions, data.model).slice(0, 12),
      landings: landings.slice(0, 12),
      referrers: a.breakdown("referrer", purchases, sessions, data.model).slice(0, 12),
      countries: a.breakdown("country", purchases, sessions, data.model).slice(0, 12),
      devices: a.breakdown("device", purchases, sessions, data.model),
      insights: a.buildInsights(summary, previous, sources, landings),
      source: "tracker" as DataSource,
      notices: [] as DataNotice[],
    };
  });

export const getJourneys = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    scopeSchema.extend({ onlyBuyers: z.boolean().default(false) }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const a = await import("./analytics.server");
    return a.listJourneys(context.supabase, data, data.onlyBuyers);
  });

export const getRealtime = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ siteIds: z.array(z.string().uuid()).min(1).max(50) }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const a = await import("./analytics.server");
    return a.realtimeSnapshot(context.supabase, data.siteIds);
  });

export const getFunnels = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => scopeSchema.parse(input))
  .handler(async ({ data, context }) => {
    const a = await import("./analytics.server");
    const { data: funnels } = await context.supabase
      .from("funnels")
      .select("id")
      .in("site_id", data.siteIds)
      .limit(10);
    const results = await Promise.all(
      (funnels ?? []).map((f) => a.runFunnel(context.supabase, f.id, data)),
    );
    return results.filter((r): r is NonNullable<typeof r> => Boolean(r));
  });

export const getGoals = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => scopeSchema.parse(input))
  .handler(async ({ data, context }) => {
    const a = await import("./analytics.server");
    return a.runGoals(context.supabase, data);
  });
