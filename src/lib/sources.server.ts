/**
 * Splits a selection of sites into Google Analytics sites and legacy tracker
 * sites (the demo workspace, and any site not yet linked to a GA property).
 *
 * Site rows are read with the caller's RLS-scoped client, so a site the
 * caller can't see is simply absent: nobody can read a property by passing a
 * site id they don't own.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/integrations/supabase/types";

import {
  GoogleNotConfiguredError,
  GoogleNotConnectedError,
  runnerForWorkspace,
  type GaRunner,
} from "./ga4.server";
import type { GaSite } from "./ga4-reports.server";
import type { DataNotice } from "./data-source";

type DB = SupabaseClient<Database>;

export type SiteSplit = {
  ga: (GaSite & { workspaceId: string })[];
  legacy: string[];
  /** The first selected site's currency, for empty states. */
  currency: string;
};

type Row = {
  id: string;
  workspace_id: string;
  currency: string;
  timezone: string;
  created_at: string;
  ga_property_id?: string | null;
};

export async function splitSites(db: DB, siteIds: string[]): Promise<SiteSplit> {
  const withGa = await db
    .from("sites")
    .select("id, workspace_id, currency, timezone, created_at, ga_property_id")
    .in("id", siteIds);
  let rows: Row[];
  if (withGa.error) {
    // GA migration not applied yet: everything is a tracker site.
    const legacy = await db
      .from("sites")
      .select("id, workspace_id, currency, timezone, created_at")
      .in("id", siteIds);
    rows = (legacy.data ?? []) as Row[];
  } else {
    rows = (withGa.data ?? []) as Row[];
  }

  // Keep the caller's order so "the first site" stays the active one.
  const byId = new Map(rows.map((r) => [r.id, r]));
  const ordered = siteIds.map((id) => byId.get(id)).filter((r): r is Row => Boolean(r));

  return {
    ga: ordered
      .filter((r) => r.ga_property_id)
      .map((r) => ({
        siteId: r.id,
        propertyId: r.ga_property_id!,
        timezone: r.timezone || "UTC",
        currency: r.currency || "USD",
        createdAt: r.created_at,
        workspaceId: r.workspace_id,
      })),
    legacy: ordered.filter((r) => !r.ga_property_id).map((r) => r.id),
    currency: ordered[0]?.currency ?? "USD",
  };
}

/**
 * One runner for every GA site in the selection. Sites normally share a
 * workspace; if not, each property is routed to its own workspace's token.
 */
export async function runnerForSites(sites: SiteSplit["ga"]): Promise<GaRunner> {
  const workspaces = Array.from(new Set(sites.map((s) => s.workspaceId)));
  const runners = new Map(
    await Promise.all(workspaces.map(async (w) => [w, await runnerForWorkspace(w)] as const)),
  );
  const forProperty = (propertyId: string) => {
    const site = sites.find((s) => s.propertyId === propertyId);
    const runner = site ? runners.get(site.workspaceId) : undefined;
    if (!runner) throw new GoogleNotConnectedError();
    return runner;
  };
  return {
    report: (propertyId, request) => forProperty(propertyId).report(propertyId, request),
    realtime: (propertyId, request) => forProperty(propertyId).realtime(propertyId, request),
  };
}

/**
 * Runs GA work for the selection. If Google isn't connected (or the server
 * has no Google keys) the page gets an empty payload carrying a "connect"
 * notice instead of an error, so it can show the connect button.
 */
export async function withGa<T>(
  sites: SiteSplit["ga"],
  work: (run: GaRunner) => Promise<T>,
  empty: (notice: DataNotice) => T,
): Promise<T> {
  try {
    const run = await runnerForSites(sites);
    return await work(run);
  } catch (e) {
    const notice = authNotice(e);
    if (!notice) throw e;
    return empty(notice);
  }
}

export function legacyExcludedNotice(count: number): DataNotice {
  return {
    kind: "info",
    message: `${count} tracker-based site${count === 1 ? " is" : "s are"} left out of this view. Link ${count === 1 ? "it" : "them"} to a Google Analytics property in site settings to include ${count === 1 ? "it" : "them"}.`,
  };
}

/** Turns "not connected"/"not configured" into a notice; re-throws the rest. */
export function authNotice(e: unknown): DataNotice | null {
  if (e instanceof GoogleNotConnectedError || e instanceof GoogleNotConfiguredError) {
    return { kind: "connect", message: e.message };
  }
  return null;
}
