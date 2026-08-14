import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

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
    const { data: goals } = await context.supabase
      .from("goals")
      .select("id, name, kind, site_id, value_minor, goal_rules(kind, operator, value)")
      .in("site_id", data.siteIds);
    return goals ?? [];
  });
