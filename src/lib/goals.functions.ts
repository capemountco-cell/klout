import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const ruleSchema = z.object({
  matchType: z.enum(["path", "event"]).default("path"),
  operator: z.enum(["equals", "contains", "starts_with"]).default("equals"),
  value: z.string().trim().min(1).max(400),
});

export const createGoal = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        siteId: z.string().uuid(),
        name: z.string().trim().min(1).max(80),
        rules: z.array(ruleSchema).min(1).max(10),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { data: goal, error } = await context.supabase
      .from("goals")
      .insert({
        site_id: data.siteId,
        name: data.name,
        kind: data.rules[0]!.matchType,
      })
      .select("id")
      .single();
    if (error || !goal) throw new Error(error?.message ?? "Could not create goal");

    const { error: ruleError } = await context.supabase.from("goal_rules").insert(
      data.rules.map((r) => ({
        goal_id: goal.id,
        match_type: r.matchType,
        operator: r.operator,
        value: r.value,
      })),
    );
    if (ruleError) throw new Error(ruleError.message);
    return { id: goal.id };
  });

export const deleteGoal = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ id: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    await context.supabase.from("goal_rules").delete().eq("goal_id", data.id);
    const { error } = await context.supabase.from("goals").delete().eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

const stepSchema = z.object({
  kind: z.enum(["path", "event"]).default("path"),
  operator: z.enum(["equals", "contains", "starts_with", "regex"]).default("equals"),
  value: z.string().trim().min(1).max(400),
  label: z.string().trim().max(80).optional(),
});

/** Reject an unsafe regex before it can ever reach the funnel engine. */
function assertValidSteps(steps: z.infer<typeof stepSchema>[]) {
  steps.forEach((s, i) => {
    if (s.operator !== "regex") return;
    if (s.value.length > 200) throw new Error(`Step ${i + 1}: regex is too long.`);
    try {
      new RegExp(s.value);
    } catch (error) {
      throw new Error(`Step ${i + 1}: invalid regular expression — ${(error as Error).message}`);
    }
  });
}

export const createFunnel = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        siteId: z.string().uuid(),
        name: z.string().trim().min(1).max(80),
        steps: z.array(stepSchema).min(2).max(10),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    assertValidSteps(data.steps);
    const { data: funnel, error } = await context.supabase
      .from("funnels")
      .insert({ site_id: data.siteId, name: data.name })
      .select("id")
      .single();
    if (error || !funnel) throw new Error(error?.message ?? "Could not create funnel");

    const { error: stepError } = await context.supabase.from("funnel_steps").insert(
      data.steps.map((s, i) => ({
        funnel_id: funnel.id,
        position: i + 1,
        kind: s.kind,
        operator: s.operator,
        value: s.value,
        label: s.label && s.label.length > 0 ? s.label : s.value,
      })),
    );
    if (stepError) throw new Error(stepError.message);
    return { id: funnel.id };
  });

/** Rename a funnel and replace its ordered steps in one save. */
export const updateFunnel = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        id: z.string().uuid(),
        name: z.string().trim().min(1).max(80),
        steps: z.array(stepSchema).min(2).max(10),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    assertValidSteps(data.steps);
    const { error: nameError } = await context.supabase
      .from("funnels")
      .update({ name: data.name })
      .eq("id", data.id);
    if (nameError) throw new Error(nameError.message);

    await context.supabase.from("funnel_steps").delete().eq("funnel_id", data.id);
    const { error: stepError } = await context.supabase.from("funnel_steps").insert(
      data.steps.map((s, i) => ({
        funnel_id: data.id,
        position: i + 1,
        kind: s.kind,
        operator: s.operator,
        value: s.value,
        label: s.label && s.label.length > 0 ? s.label : s.value,
      })),
    );
    if (stepError) throw new Error(stepError.message);
    return { id: data.id };
  });

/** Live match counts for a draft step, so the editor never saves a dead step. */
export const previewSteps = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        siteId: z.string().uuid(),
        days: z.number().int().min(1).max(90).default(30),
        steps: z.array(stepSchema).min(1).max(10),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    assertValidSteps(data.steps);
    const { makeStepMatcher } = await import("./metrics");
    const since = new Date(Date.now() - data.days * 86_400_000).toISOString();
    const { data: events } = await context.supabase
      .from("events")
      .select("visitor_id, path, name")
      .eq("site_id", data.siteId)
      .gte("occurred_at", since)
      .limit(20000);

    const rows = events ?? [];
    return data.steps.map((s) => {
      const match = makeStepMatcher(s.kind, s.operator, s.value);
      const visitors = new Set<string>();
      let hits = 0;
      const samples = new Set<string>();
      for (const e of rows) {
        if (!match(e.path ?? "", e.name)) continue;
        hits += 1;
        if (e.visitor_id) visitors.add(e.visitor_id);
        if (samples.size < 3) samples.add(s.kind === "event" ? (e.name ?? "") : (e.path ?? "/"));
      }
      return {
        value: s.value,
        hits,
        visitors: visitors.size,
        samples: Array.from(samples),
      };
    });
  });


export const deleteFunnel = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ id: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    await context.supabase.from("funnel_steps").delete().eq("funnel_id", data.id);
    const { error } = await context.supabase.from("funnels").delete().eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

/** Definitions (not results) for the Goals & funnels screen. */
export const listDefinitions = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ siteIds: z.array(z.string().uuid()).min(1).max(50) }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const [{ data: goals }, { data: funnels }] = await Promise.all([
      context.supabase
        .from("goals")
        .select("id, name, kind, site_id, goal_rules(match_type, operator, value)")
        .in("site_id", data.siteIds)
        .order("created_at", { ascending: true }),
      context.supabase
        .from("funnels")
        .select("id, name, site_id, funnel_steps(position, kind, value, label)")
        .in("site_id", data.siteIds)
        .order("created_at", { ascending: true }),
    ]);
    return {
      goals: (goals ?? []).map((g) => ({
        id: g.id,
        name: g.name,
        siteId: g.site_id,
        rules: (g.goal_rules ?? []).map((r) => ({
          matchType: r.match_type,
          operator: r.operator,
          value: r.value,
        })),
      })),
      funnels: (funnels ?? []).map((f) => ({
        id: f.id,
        name: f.name,
        siteId: f.site_id,
        steps: (f.funnel_steps ?? [])
          .slice()
          .sort((a, b) => a.position - b.position)
          .map((s) => ({ position: s.position, kind: s.kind, value: s.value, label: s.label })),
      })),
    };
  });

/** Live install status for the onboarding tracker step. */
export const getSiteStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ siteId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const since = new Date(Date.now() - 30 * 60_000).toISOString();
    const [site, recent, total, purchases] = await Promise.all([
      context.supabase
        .from("sites")
        .select("id, name, last_event_at")
        .eq("id", data.siteId)
        .maybeSingle(),
      context.supabase
        .from("events")
        .select("type, path, name, occurred_at")
        .eq("site_id", data.siteId)
        .gte("occurred_at", since)
        .order("occurred_at", { ascending: false })
        .limit(20),
      context.supabase
        .from("events")
        .select("id", { count: "exact", head: true })
        .eq("site_id", data.siteId),
      context.supabase
        .from("purchases")
        .select("amount_minor, currency, external_order_id, occurred_at")
        .eq("site_id", data.siteId)
        .order("occurred_at", { ascending: false })
        .limit(5),
    ]);

    const lastEventAt = site.data?.last_event_at ?? null;
    const fresh = lastEventAt ? Date.now() - new Date(lastEventAt).getTime() < 10 * 60_000 : false;
    return {
      lastEventAt,
      live: fresh,
      eventsTotal: total.count ?? 0,
      eventsLast30Min: recent.data?.length ?? 0,
      recent: (recent.data ?? []).map((e) => ({
        label: e.type === "pageview" ? (e.path ?? "/") : (e.name ?? e.type),
        at: e.occurred_at,
      })),
      purchases: (purchases.data ?? []).map((p) => ({
        orderId: p.external_order_id,
        amountMinor: Number(p.amount_minor),
        currency: p.currency,
        at: p.occurred_at,
      })),
      revenueMinor: (purchases.data ?? []).reduce((n, p) => n + Number(p.amount_minor), 0),
    };
  });
