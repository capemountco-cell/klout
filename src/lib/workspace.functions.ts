import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/lib/supabase/auth-middleware";

export const getWorkspace = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { loadWorkspace } = await import("./workspace.server");
    return loadWorkspace(context.supabase, context.userId);
  });

export const createSite = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        name: z.string().trim().min(1).max(80),
        domain: z
          .string()
          .trim()
          .max(200)
          .transform((v) => v.replace(/^https?:\/\//, "").replace(/\/.*$/, "").toLowerCase()),
        currency: z.string().length(3).default("USD"),
        timezone: z.string().max(60).default("UTC"),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { loadWorkspace, randomToken } = await import("./workspace.server");
    const { normalizeHost, sha256Hex } = await import("./ingest.server");
    const ws = await loadWorkspace(context.supabase, context.userId);
    const workspaceId = ws.realWorkspaceId ?? ws.workspaceId;

    const { data: site, error } = await context.supabase
      .from("klout_sites")
      .insert({
        workspace_id: workspaceId,
        name: data.name,
        domain: data.domain || null,
        currency: data.currency.toUpperCase(),
        timezone: data.timezone,
        // Store the registrable host so a site entered as www.example.com still
        // accepts events from example.com (and every subdomain), which is by far
        // the most common reason a fresh install looks like it is not tracking.
        allowed_hosts: [normalizeHost(data.domain)].filter((h): h is string => Boolean(h)),
      })
      .select("id")
      .single();
    if (error || !site) throw new Error(error?.message ?? "Could not create site");

    const publicKey = randomToken("rv");
    const secret = randomToken("rvs", 24);
    // Tracking keys are ingestion credentials: writable only server-side,
    // and only after the caller proved they can create the site above.
    const { supabaseAdmin } = await import("@/lib/supabase/client.server");
    const { error: keyError } = await supabaseAdmin.from("klout_tracking_keys").insert({
      site_id: site.id,
      public_key: publicKey,
      secret_hash: await sha256Hex(secret),
      secret_hint: `${secret.slice(0, 7)}…${secret.slice(-4)}`,
    });
    if (keyError) throw new Error(keyError.message);

    // The secret is returned exactly once, at creation time.
    return { siteId: site.id, publicKey, secret };
  });

export const updateSite = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        siteId: z.string().uuid(),
        name: z.string().trim().min(1).max(80),
        domain: z.string().trim().max(200),
        currency: z.string().length(3),
        timezone: z.string().max(60),
        allowedHosts: z.array(z.string().trim().max(200)).max(20),
        tagIds: z.array(z.string().uuid()).max(20),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { normalizeHost } = await import("./ingest.server");
    const { error } = await context.supabase
      .from("klout_sites")
      .update({
        name: data.name,
        domain: data.domain || null,
        currency: data.currency.toUpperCase(),
        timezone: data.timezone,
        allowed_hosts: Array.from(
          new Set(
            data.allowedHosts
              .map((host) => normalizeHost(host))
              .filter((host): host is string => Boolean(host)),
          ),
        ),
      })
      .eq("id", data.siteId);
    if (error) throw new Error(error.message);

    await context.supabase.from("klout_site_tags").delete().eq("site_id", data.siteId);
    if (data.tagIds.length > 0) {
      await context.supabase
        .from("klout_site_tags")
        .insert(data.tagIds.map((tag_id) => ({ site_id: data.siteId, tag_id })));
    }
    return { ok: true };
  });

export const rotateSecret = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ siteId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { randomToken } = await import("./workspace.server");
    const { sha256Hex } = await import("./ingest.server");
    const secret = randomToken("rvs", 24);
    // Confirm the caller can actually reach this site (RLS) before using admin.
    const { data: allowed } = await context.supabase
      .from("klout_sites")
      .select("id")
      .eq("id", data.siteId)
      .maybeSingle();
    if (!allowed) throw new Error("Site not found");
    const { supabaseAdmin } = await import("@/lib/supabase/client.server");
    const { error } = await supabaseAdmin
      .from("klout_tracking_keys")
      .update({
        secret_hash: await sha256Hex(secret),
        secret_hint: `${secret.slice(0, 7)}…${secret.slice(-4)}`,
      })
      .eq("site_id", data.siteId)
      .is("revoked_at", null);
    if (error) throw new Error(error.message);
    return { secret };
  });

export const upsertTag = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        id: z.string().uuid().optional(),
        name: z.string().trim().min(1).max(40),
        color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { loadWorkspace } = await import("./workspace.server");
    const ws = await loadWorkspace(context.supabase, context.userId);
    const workspaceId = ws.realWorkspaceId ?? ws.workspaceId;
    if (data.id) {
      await context.supabase
        .from("klout_tags")
        .update({ name: data.name, color: data.color })
        .eq("id", data.id);
      return { id: data.id };
    }
    const { data: tag, error } = await context.supabase
      .from("klout_tags")
      .insert({ workspace_id: workspaceId, name: data.name, color: data.color })
      .select("id")
      .single();
    if (error || !tag) throw new Error(error?.message ?? "Could not create tag");
    return { id: tag.id };
  });

export const deleteTag = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ id: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    await context.supabase.from("klout_tags").delete().eq("id", data.id);
    return { ok: true };
  });
