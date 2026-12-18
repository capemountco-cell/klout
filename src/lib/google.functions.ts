import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

import type { GoogleStatus } from "./data-source";

/**
 * The caller's own (non-demo) workspace. Membership is read with the caller's
 * RLS-scoped client, which is what proves they may act for that workspace
 * before any service-role call touches its Google connection.
 */
async function ownWorkspaceId(
  db: Parameters<typeof import("./workspace.server").loadWorkspace>[0],
  userId: string,
): Promise<string> {
  const { loadWorkspace } = await import("./workspace.server");
  const ws = await loadWorkspace(db, userId);
  return ws.realWorkspaceId ?? ws.workspaceId;
}

export const getGoogleStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<GoogleStatus> => {
    const ga = await import("./ga4.server");
    const workspaceId = await ownWorkspaceId(context.supabase, context.userId);
    return ga.connectionStatus(workspaceId);
  });

export const startGoogleConnect = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        origin: z.string().url().max(200),
        returnTo: z.string().max(200).default("/stats"),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const ga = await import("./ga4.server");
    const workspaceId = await ownWorkspaceId(context.supabase, context.userId);
    const url = await ga.buildAuthUrl({
      workspaceId,
      userId: context.userId,
      returnTo: data.returnTo,
      origin: new URL(data.origin).origin,
    });
    return { url };
  });

export const disconnectGoogle = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const ga = await import("./ga4.server");
    const workspaceId = await ownWorkspaceId(context.supabase, context.userId);
    await ga.deleteConnection(workspaceId);
    return { ok: true };
  });

export type PropertyChoice = {
  propertyId: string;
  displayName: string;
  accountName: string;
  /** Site already linked to this property, if any. */
  linkedSiteId: string | null;
};

export const listGaProperties = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<PropertyChoice[]> => {
    const ga = await import("./ga4.server");
    const workspaceId = await ownWorkspaceId(context.supabase, context.userId);
    const token = await ga.accessTokenFor(workspaceId);
    const [properties, { data: linked }] = await Promise.all([
      ga.listProperties(token),
      context.supabase
        .from("sites")
        .select("id, ga_property_id")
        .eq("workspace_id", workspaceId)
        .not("ga_property_id", "is", null),
    ]);
    const byProperty = new Map((linked ?? []).map((s) => [s.ga_property_id, s.id]));
    return properties.map((p) => ({ ...p, linkedSiteId: byProperty.get(p.propertyId) ?? null }));
  });

const propertyId = z.string().regex(/^\d{1,20}$/, "Not a GA4 property id");

/** Creates one site per chosen property, named and configured from GA. */
export const addGaSites = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ propertyIds: z.array(propertyId).min(1).max(50) }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const ga = await import("./ga4.server");
    const workspaceId = await ownWorkspaceId(context.supabase, context.userId);
    const token = await ga.accessTokenFor(workspaceId);

    // Only properties this Google account can actually see may be added.
    const visible = new Set((await ga.listProperties(token)).map((p) => p.propertyId));
    const { data: existing } = await context.supabase
      .from("sites")
      .select("id, ga_property_id")
      .eq("workspace_id", workspaceId);
    const already = new Map((existing ?? []).map((s) => [s.ga_property_id, s.id]));

    const siteIds: string[] = [];
    for (const id of data.propertyIds) {
      if (!visible.has(id))
        throw new Error(`Property ${id} isn't available to this Google account`);
      const linked = already.get(id);
      if (linked) {
        siteIds.push(linked);
        continue;
      }
      const details = await ga.propertyDetails(token, id);
      const { data: site, error } = await context.supabase
        .from("sites")
        .insert({
          workspace_id: workspaceId,
          name: details.displayName.slice(0, 80),
          domain: details.domain,
          currency: details.currencyCode.toUpperCase().slice(0, 3),
          timezone: details.timeZone,
          allowed_hosts: details.domain ? [details.domain] : [],
          ga_property_id: id,
          ga_property_name: details.displayName,
        })
        .select("id")
        .single();
      if (error || !site) throw new Error(error?.message ?? "Could not add the site");
      siteIds.push(site.id);
    }
    return { siteIds };
  });

/** Points an existing site at a GA property (or back to the tracker with null). */
export const linkSiteToProperty = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ siteId: z.string().uuid(), propertyId: propertyId.nullable() }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const ga = await import("./ga4.server");
    const workspaceId = await ownWorkspaceId(context.supabase, context.userId);

    if (data.propertyId === null) {
      const { error } = await context.supabase
        .from("sites")
        .update({ ga_property_id: null, ga_property_name: null })
        .eq("id", data.siteId)
        .eq("workspace_id", workspaceId);
      if (error) throw new Error(error.message);
      return { ok: true };
    }

    const token = await ga.accessTokenFor(workspaceId);
    const visible = await ga.listProperties(token);
    if (!visible.some((p) => p.propertyId === data.propertyId)) {
      throw new Error("That property isn't available to the connected Google account");
    }
    const details = await ga.propertyDetails(token, data.propertyId);
    const { data: updated, error } = await context.supabase
      .from("sites")
      .update({
        ga_property_id: data.propertyId,
        ga_property_name: details.displayName,
        currency: details.currencyCode.toUpperCase().slice(0, 3),
        timezone: details.timeZone,
      })
      .eq("id", data.siteId)
      .eq("workspace_id", workspaceId)
      .select("id")
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!updated) throw new Error("Site not found");
    return { ok: true };
  });
