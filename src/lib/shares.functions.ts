import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/lib/supabase/auth-middleware";
import type { Database } from "@/lib/supabase/types";

type Patch = Database["public"]["Tables"]["klout_shared_dashboards"]["Update"];

const configSchema = z.object({
  siteId: z.string().uuid(),
  title: z.string().max(120).nullable().default(null),
  rangeKind: z.enum(["relative", "fixed"]).default("relative"),
  rangeId: z.enum(["24h", "7d", "30d", "90d"]).default("30d"),
  from: z.string().datetime().nullable().default(null),
  to: z.string().datetime().nullable().default(null),
  metrics: z.array(z.string().max(40)).min(1).max(12),
  expiresAt: z.string().datetime().nullable().default(null),
});

const SELECT =
  "id, workspace_id, site_id, title, range_kind, range_id, from_at, to_at, metrics, expires_at, revoked_at, access_count, last_accessed_at, created_at, updated_at";

export const createShareLink = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => configSchema.parse(input))
  .handler(async ({ data, context }) => {
    const s = await import("./shares.server");
    const { sanitizeMetrics } = await import("./share-metrics");

    // Ownership: the RLS-scoped client only sees sites the caller may read.
    const { data: site } = await context.supabase
      .from("klout_sites")
      .select("id, workspace_id")
      .eq("id", data.siteId)
      .maybeSingle();
    if (!site) throw new Error("Site not found");

    const token = s.generateShareToken();
    const tokenHash = await s.hashShareToken(token);

    const { data: row, error } = await context.supabase
      .from("klout_shared_dashboards")
      .insert({
        workspace_id: site.workspace_id,
        site_id: site.id,
        created_by: context.userId,
        title: data.title,
        range_kind: data.rangeKind,
        range_id: data.rangeId,
        from_at: data.rangeKind === "fixed" ? data.from : null,
        to_at: data.rangeKind === "fixed" ? data.to : null,
        metrics: sanitizeMetrics(data.metrics),
        token_hash: tokenHash,
        expires_at: data.expiresAt,
      })
      .select(SELECT)
      .single();
    if (error) throw new Error(error.message);

    return { share: row, token };
  });

export const listShareLinks = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data } = await context.supabase
      .from("klout_shared_dashboards")
      .select(`${SELECT}, sites:klout_sites!inner(name, domain)`)
      .order("created_at", { ascending: false })
      .limit(100);
    return data ?? [];
  });

export const updateShareLink = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    configSchema.partial().extend({ id: z.string().uuid() }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const { sanitizeMetrics } = await import("./share-metrics");
    const patch: Patch = {};
    if (data.title !== undefined) patch["title"] = data.title;
    if (data.siteId !== undefined) {
      const { data: site } = await context.supabase
        .from("klout_sites")
        .select("id, workspace_id")
        .eq("id", data.siteId)
        .maybeSingle();
      if (!site) throw new Error("Site not found");
      patch["site_id"] = site.id;
      patch["workspace_id"] = site.workspace_id;
    }
    if (data.rangeKind !== undefined) patch["range_kind"] = data.rangeKind;
    if (data.rangeId !== undefined) patch["range_id"] = data.rangeId;
    if (data.rangeKind === "fixed") {
      patch["from_at"] = data.from ?? null;
      patch["to_at"] = data.to ?? null;
    } else if (data.rangeKind === "relative") {
      patch["from_at"] = null;
      patch["to_at"] = null;
    }
    if (data.metrics !== undefined) patch["metrics"] = sanitizeMetrics(data.metrics);
    if (data.expiresAt !== undefined) patch["expires_at"] = data.expiresAt;

    const { data: row, error } = await context.supabase
      .from("klout_shared_dashboards")
      .update(patch)
      .eq("id", data.id)
      .select(SELECT)
      .single();
    if (error) throw new Error(error.message);
    return row;
  });

export const setShareRevoked = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ id: z.string().uuid(), revoked: z.boolean() }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase
      .from("klout_shared_dashboards")
      .update({ revoked_at: data.revoked ? new Date().toISOString() : null })
      .eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const deleteShareLink = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ id: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase
      .from("klout_shared_dashboards")
      .delete()
      .eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

/** Issues a fresh token for a link whose token was lost. Changes the URL. */
export const regenerateShareToken = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ id: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const s = await import("./shares.server");
    const token = s.generateShareToken();
    const { error } = await context.supabase
      .from("klout_shared_dashboards")
      .update({ token_hash: await s.hashShareToken(token) })
      .eq("id", data.id);
    if (error) throw new Error(error.message);
    return { token };
  });
