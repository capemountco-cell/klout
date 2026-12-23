import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/lib/supabase/types";

type DB = SupabaseClient<Database>;

export const DEMO_WORKSPACE_ID = "00000000-0000-4000-8000-000000000001";

export type SiteSummary = {
  id: string;
  name: string;
  domain: string | null;
  currency: string;
  timezone: string;
  allowedHosts: string[];
  workspaceId: string;
  lastEventAt: string | null;
  publicKey: string | null;
  hasSecret: boolean;
  secretHint: string | null;
  tagIds: string[];
};

export type WorkspaceBundle = {
  realWorkspaceId?: string;
  realWorkspaceName?: string;
  workspaceId: string;
  workspaceName: string;
  isDemo: boolean;
  role: string;
  sites: SiteSummary[];
  tags: { id: string; name: string; color: string }[];
};

/** Load the caller's workspace, creating one on first sign-in. */
export async function loadWorkspace(db: DB, userId: string): Promise<WorkspaceBundle> {
  type Membership = { role: string; workspaces: { id: string; name: string; is_demo: boolean } };
  const { data: found } = await db
    .from("klout_workspace_members")
    .select("role, workspaces:klout_workspaces!inner(id, name, is_demo)")
    .eq("user_id", userId)
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();

  let membership = found as Membership | null;
  if (!membership) {
    const { data: workspace, error } = await db
      .from("klout_workspaces")
      .insert({ name: "My workspace", owner_id: userId })
      .select("id, name, is_demo")
      .single();
    if (error || !workspace) throw new Error("Could not create your workspace");
    await db.from("klout_workspace_members").insert({
      workspace_id: workspace.id,
      user_id: userId,
      role: "owner",
    });
    membership = { role: "owner", workspaces: workspace };
  }

  const ws = membership.workspaces;

  const bundle = await loadWorkspaceRows(db, ws.id, ws.name, ws.is_demo, membership.role);
  if (bundle.sites.length === 0 && ws.id !== DEMO_WORKSPACE_ID) {
    // Brand-new workspace: show the read-only demo data so the product is
    // never an empty shell before the tracker is installed.
    const demo = await loadWorkspaceRows(db, DEMO_WORKSPACE_ID, "Demo data", true, "viewer");
    return { ...demo, realWorkspaceId: ws.id, realWorkspaceName: ws.name };
  }
  return { ...bundle, realWorkspaceId: ws.id, realWorkspaceName: ws.name };
}

async function loadWorkspaceRows(
  db: DB,
  workspaceId: string,
  workspaceName: string,
  isDemo: boolean,
  role: string,
): Promise<WorkspaceBundle> {
  const [{ data: sites }, { data: tags }, { data: siteTags }] = await Promise.all([
    db
      .from("klout_sites")
      .select(
        "id, name, domain, currency, timezone, allowed_hosts, workspace_id, last_event_at, tracking_keys:klout_tracking_keys(public_key, secret_hash, secret_hint, revoked_at)",
      )
      .eq("workspace_id", workspaceId)
      .order("created_at", { ascending: true }),
    db.from("klout_tags").select("id, name, color").eq("workspace_id", workspaceId).order("name"),
    db.from("klout_site_tags").select("site_id, tag_id"),
  ]);

  return {
    workspaceId,
    workspaceName,
    isDemo,
    role,
    tags: tags ?? [],
    sites: (sites ?? []).map((s) => {
      const key = (s.tracking_keys ?? []).find((k) => !k.revoked_at);
      return {
        id: s.id,
        name: s.name,
        domain: s.domain,
        currency: s.currency,
        timezone: s.timezone,
        allowedHosts: s.allowed_hosts ?? [],
        workspaceId: s.workspace_id,
        lastEventAt: s.last_event_at,
        publicKey: key?.public_key ?? null,
        hasSecret: Boolean(key?.secret_hash),
        secretHint: key?.secret_hint ?? null,
        tagIds: (siteTags ?? []).filter((t) => t.site_id === s.id).map((t) => t.tag_id),
      };
    }),
  };
}

export function randomToken(prefix: string, bytes = 16): string {
  const buf = new Uint8Array(bytes);
  crypto.getRandomValues(buf);
  const hex = Array.from(buf, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${prefix}_${hex}`;
}
