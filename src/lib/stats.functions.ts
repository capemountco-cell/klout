import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const windowSchema = z.object({
  siteIds: z.array(z.string().uuid()).min(1).max(50),
  from: z.string().datetime(),
  to: z.string().datetime(),
});

const statsSchema = windowSchema.extend({
  granularity: z.enum(["hour", "day", "month"]).default("day"),
  excludeBounces: z.boolean().default(false),
  compare: z.enum(["previous", "yoy", "none"]).default("previous"),
});

export const getStats = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => statsSchema.parse(input))
  .handler(async ({ data, context }) => {
    const s = await import("./stats.server");
    return s.loadStats(context.supabase, data);
  });

export const getLive = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ siteIds: z.array(z.string().uuid()).min(1).max(50) }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const s = await import("./stats.server");
    return s.loadLive(context.supabase, data.siteIds);
  });

export const getRichInsights = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    windowSchema
      .extend({
        model: z.enum(["first_touch", "last_non_direct"]),
        siteLabel: z.string().max(200).default("Selected site"),
        periodLabel: z.string().max(80).default("this period"),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const a = await import("./analytics.server");
    const s = await import("./stats.server");
    const i = await import("./insights.server");

    const scope = {
      siteIds: data.siteIds,
      from: data.from,
      to: data.to,
      model: data.model,
    };
    const previousScope = a.comparePeriod(scope);

    const [purchases, sessions, prevPurchases, prevSessions, totals, comparison, goals, funnelIds] =
      await Promise.all([
        a.fetchPurchases(context.supabase, scope),
        a.fetchSessions(context.supabase, scope),
        a.fetchPurchases(context.supabase, previousScope),
        a.fetchSessions(context.supabase, previousScope),
        s.fetchTotals(context.supabase, data.siteIds, data.from, data.to, false),
        (async () => {
          const w = s.shiftPeriod(data, "previous");
          return s.fetchTotals(context.supabase, data.siteIds, w.from, w.to, false);
        })(),
        a.runGoals(context.supabase, scope),
        context.supabase.from("funnels").select("id").in("site_id", data.siteIds).limit(5),
      ]);

    const [pages, entries, exits, channels, devices, browsers, visitorTypes] = await Promise.all([
      s.fetchBreakdown(context.supabase, data.siteIds, data.from, data.to, "page"),
      s.fetchBreakdown(context.supabase, data.siteIds, data.from, data.to, "entry"),
      s.fetchBreakdown(context.supabase, data.siteIds, data.from, data.to, "exit"),
      s.fetchBreakdown(context.supabase, data.siteIds, data.from, data.to, "channel"),
      s.fetchBreakdown(context.supabase, data.siteIds, data.from, data.to, "device"),
      s.fetchBreakdown(context.supabase, data.siteIds, data.from, data.to, "browser"),
      s.fetchBreakdown(context.supabase, data.siteIds, data.from, data.to, "visitor_type"),
    ]);

    const funnels = (
      await Promise.all(
        (funnelIds.data ?? []).map((f) => a.runFunnel(context.supabase, f.id, scope)),
      )
    ).filter((f): f is NonNullable<typeof f> => Boolean(f));

    const summary = a.summarize(purchases, sessions);
    const previous = a.summarize(prevPurchases, prevSessions);

    return i.buildRichInsights({
      siteLabel: data.siteLabel,
      periodLabel: data.periodLabel,
      currency: summary.currency,
      summary,
      previous,
      sources: a.breakdown("source", purchases, sessions, data.model),
      landings: a.breakdown("landing", purchases, sessions, data.model),
      campaigns: a.breakdown("campaign", purchases, sessions, data.model),
      totals,
      comparison,
      pages,
      entries,
      exits,
      channels,
      devices,
      browsers,
      visitorTypes,
      goals: goals.map((g) => ({
        name: g.name,
        completions: g.completions,
        conversionRate: g.conversionRate,
        visitors: g.visitors,
      })),
      funnels: funnels.map((f) => ({
        name: f.name,
        steps: f.steps.map((step) => ({
          label: step.label,
          entered: step.entered,
          dropOff: step.dropOff,
          overallConversion: step.overallConversion,
        })),
      })),
    });
  });
