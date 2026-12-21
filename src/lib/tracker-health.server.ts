/**
 * Server-only tracker health + debugger queries.
 *
 * Reads always go through the caller's RLS-scoped client, so a user can only
 * ever inspect their own sites. Writes (diagnostic results, synthetic pings)
 * happen with the admin client only after that ownership read succeeded.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/lib/supabase/types";
import {
  ERROR_FIXES,
  ERROR_LABELS,
  classifyTracker,
  hostnameOf,
  logIngest,
  sanitizeDetail,
  type ErrorCategory,
} from "./tracker.server";

type DB = SupabaseClient<Database>;

const CHECK_COOLDOWN_MS = 60_000;
const TEST_EVENT_COOLDOWN_MS = 30_000;

type SiteRow = {
  id: string;
  name: string;
  domain: string | null;
  allowed_hosts: string[] | null;
  last_event_at: string | null;
};

async function requireSite(db: DB, siteId: string): Promise<SiteRow> {
  const { data } = await db
    .from("klout_sites")
    .select("id, name, domain, allowed_hosts, last_event_at")
    .eq("id", siteId)
    .maybeSingle();
  if (!data) throw new Error("Site not found");
  return data as SiteRow;
}

async function publicKeyFor(db: DB, siteId: string): Promise<string | null> {
  const { data } = await db
    .from("klout_tracking_keys")
    .select("public_key, revoked_at")
    .eq("site_id", siteId)
    .is("revoked_at", null)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  return data?.public_key ?? null;
}

export type TrackerHealth = Awaited<ReturnType<typeof loadTrackerHealth>>;

export async function loadTrackerHealth(db: DB, siteId: string) {
  const site = await requireSite(db, siteId);
  const since = new Date(Date.now() - 86_400_000).toISOString();

  const weekAgo = new Date(Date.now() - 7 * 86_400_000).toISOString();
  const [recent, lastAccepted, lastRejected, everRow, diag, key, botRows] = await Promise.all([
    db
      .from("klout_ingest_log")
      .select("accepted, error_category, tracker_version, hostname")
      .eq("site_id", siteId)
      .eq("is_diagnostic", false)
      .gte("occurred_at", since)
      .order("occurred_at", { ascending: false })
      .limit(2000),
    db
      .from("klout_ingest_log")
      .select("occurred_at, path, event_type, tracker_version, hostname")
      .eq("site_id", siteId)
      .eq("accepted", true)
      .eq("is_diagnostic", false)
      .order("occurred_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    db
      .from("klout_ingest_log")
      .select("occurred_at, error_category, detail")
      .eq("site_id", siteId)
      .eq("accepted", false)
      .order("occurred_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    db
      .from("klout_events")
      .select("id", { count: "exact", head: true })
      .eq("site_id", siteId),
    db.from("klout_site_diagnostics").select("*").eq("site_id", siteId).maybeSingle(),
    publicKeyFor(db, siteId),
    db
      .from("klout_ingest_log")
      .select("occurred_at, bot_name, country, path, referrer_host")
      .eq("site_id", siteId)
      .eq("error_category", "bot_filtered")
      .gte("occurred_at", weekAgo)
      .order("occurred_at", { ascending: false })
      .limit(5000),
  ]);

  const rows = recent.data ?? [];
  const acceptedLast24h = rows.filter((r) => r.accepted).length;
  // Filtered bots are logged so the debugger can explain them, but they are a
  // deliberate exclusion rather than a broken install, so they must never push
  // a healthy site into "needs attention".
  const botFilteredLast24h = rows.filter((r) => r.error_category === "bot_filtered").length;
  const rejectedRows = rows.filter((r) => !r.accepted && r.error_category !== "bot_filtered");
  const rejectedLast24h = rejectedRows.length;

  const tally = new Map<string, number>();
  for (const r of rejectedRows) {
    if (!r.error_category) continue;
    tally.set(r.error_category, (tally.get(r.error_category) ?? 0) + 1);
  }
  const topRejection =
    (Array.from(tally.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] as ErrorCategory | undefined) ??
    null;

  const everReceived = (everRow.count ?? 0) > 0 || Boolean(lastAccepted.data);
  const diagnostic = diag.data
    ? {
        lastCheckAt: diag.data.last_check_at,
        scriptFound: diag.data.script_found,
        keyFound: diag.data.key_found,
        errorCategory: (diag.data.error_category as ErrorCategory | null) ?? null,
        checkedUrl: diag.data.checked_url,
        httpStatus: diag.data.http_status,
        detail: diag.data.detail,
      }
    : null;

  const verdict = classifyTracker({
    everReceived,
    lastEventAt: site.last_event_at,
    acceptedLast24h,
    rejectedLast24h,
    botFilteredLast24h,
    topRejection,
    diagnostic: diagnostic
      ? {
          lastCheckAt: diagnostic.lastCheckAt,
          scriptFound: diagnostic.scriptFound,
          keyFound: diagnostic.keyFound,
          errorCategory: diagnostic.errorCategory,
        }
      : null,
  });

  const observedVersion =
    rows.find((r) => r.tracker_version)?.tracker_version ??
    lastAccepted.data?.tracker_version ??
    diag.data?.tracker_version ??
    null;
  const observedHostname =
    rows.find((r) => r.hostname)?.hostname ??
    lastAccepted.data?.hostname ??
    diag.data?.observed_hostname ??
    null;

  return {
    siteId,
    siteName: site.name,
    status: verdict.status,
    explanation: verdict.explanation,
    nextSteps: verdict.nextSteps,
    lastEventAt: lastAccepted.data?.occurred_at ?? site.last_event_at,
    lastPath: lastAccepted.data?.path ?? null,
    acceptedLast24h,
    rejectedLast24h,
    botFilteredLast24h,
    rejectionBreakdown: Array.from(tally.entries())
      .map(([category, count]) => ({
        category: category as ErrorCategory,
        label: ERROR_LABELS[category as ErrorCategory] ?? category,
        fix: ERROR_FIXES[category as ErrorCategory] ?? null,
        count,
      }))
      .sort((a, b) => b.count - a.count),
    lastRejection: lastRejected.data
      ? {
          at: lastRejected.data.occurred_at,
          category: (lastRejected.data.error_category as ErrorCategory | null) ?? null,
          detail: lastRejected.data.detail,
        }
      : null,
    trackerVersion: observedVersion,
    configuredHostnames: site.allowed_hosts ?? [],
    configuredDomain: site.domain,
    observedHostname,
    publicKey: key,
    diagnostic,
    automated: summarizeAutomated(botRows.data ?? []),
  };
}

type BotRow = {
  occurred_at: string;
  bot_name: string | null;
  country: string | null;
  path: string | null;
  referrer_host: string | null;
};

function top(values: (string | null)[], n: number) {
  const tally = new Map<string, number>();
  for (const v of values) {
    const key = v || "Unknown";
    tally.set(key, (tally.get(key) ?? 0) + 1);
  }
  return Array.from(tally.entries())
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, n);
}

/**
 * Who the filtered automated traffic was, over the last 7 days. A spike in
 * another tool's "users" is usually one of these: naming the client, its
 * country, the pages it walked and the hour it arrived answers "what was that?".
 */
export function summarizeAutomated(rows: BotRow[]) {
  const byHour = new Map<string, number>();
  for (const r of rows) {
    const hour = r.occurred_at.slice(0, 13) + ":00:00Z";
    byHour.set(hour, (byHour.get(hour) ?? 0) + 1);
  }
  const peak = Array.from(byHour.entries()).sort((a, b) => b[1] - a[1])[0] ?? null;
  const peakRows = peak ? rows.filter((r) => r.occurred_at.startsWith(peak[0].slice(0, 13))) : [];
  return {
    total: rows.length,
    clients: top(rows.map((r) => r.bot_name), 6),
    countries: top(rows.map((r) => r.country), 5),
    paths: top(rows.map((r) => r.path), 5),
    referrers: top(rows.map((r) => r.referrer_host ?? "none"), 4),
    peakHour: peak
      ? { hour: peak[0], count: peak[1], clients: top(peakRows.map((r) => r.bot_name), 3) }
      : null,
  };
}

export async function loadIngestLog(
  db: DB,
  args: {
    siteId: string;
    outcome: "all" | "accepted" | "rejected";
    eventType: string;
    errorCategory: string;
    hours: number;
    limit: number;
  },
) {
  await requireSite(db, args.siteId);
  const since = new Date(Date.now() - args.hours * 3_600_000).toISOString();

  let query = db
    .from("klout_ingest_log")
    .select(
      "id, occurred_at, accepted, is_diagnostic, event_type, path, status, error_category, detail, hostname, tracker_version",
    )
    .eq("site_id", args.siteId)
    .gte("occurred_at", since)
    .order("occurred_at", { ascending: false })
    .limit(args.limit);

  if (args.outcome !== "all") query = query.eq("accepted", args.outcome === "accepted");
  if (args.eventType !== "all") query = query.eq("event_type", args.eventType);
  if (args.errorCategory !== "all") query = query.eq("error_category", args.errorCategory);

  const { data } = await query;

  // Only safe diagnostic fields leave the server.
  return (data ?? []).map((row) => ({
    id: row.id,
    at: row.occurred_at,
    accepted: row.accepted,
    diagnostic: row.is_diagnostic,
    eventType: row.event_type,
    path: row.path,
    status: row.status,
    category: (row.error_category as ErrorCategory | null) ?? null,
    categoryLabel: row.error_category
      ? (ERROR_LABELS[row.error_category as ErrorCategory] ?? row.error_category)
      : null,
    detail: sanitizeDetail(row.detail),
    hostname: row.hostname,
    trackerVersion: row.tracker_version,
  }));
}

/** Fetch the configured homepage and look for the snippet + this site's key. */
export async function runInstallationCheck(db: DB, siteId: string) {
  const site = await requireSite(db, siteId);
  const key = await publicKeyFor(db, siteId);

  const { data: previous } = await db
    .from("klout_site_diagnostics")
    .select("last_check_at")
    .eq("site_id", siteId)
    .maybeSingle();
  if (
    previous?.last_check_at &&
    Date.now() - new Date(previous.last_check_at).getTime() < CHECK_COOLDOWN_MS
  ) {
    return { rateLimited: true as const, retryInSeconds: 60 };
  }

  const host = site.domain ?? site.allowed_hosts?.[0] ?? null;
  const { supabaseAdmin } = await import("@/lib/supabase/client.server");

  if (!host) {
    await supabaseAdmin.from("klout_site_diagnostics").upsert({
      site_id: siteId,
      last_check_at: new Date().toISOString(),
      checked_url: null,
      script_found: false,
      key_found: false,
      http_status: null,
      error_category: "blocked",
      detail: "No domain is configured for this website, so there is no page to inspect.",
    });
    return {
      rateLimited: false as const,
      checkedUrl: null,
      scriptFound: false,
      keyFound: false,
      httpStatus: null,
      category: "blocked" as ErrorCategory,
      detail: "Add your website domain in site settings, then run the check again.",
    };
  }

  const url = /^https?:\/\//.test(host) ? host : `https://${host}`;
  let status: number | null = null;
  let scriptFound = false;
  let keyFound = false;
  let category: ErrorCategory | null = null;
  let detail: string | null = null;
  let version: string | null = null;

  try {
    const response = await fetch(url, {
      redirect: "follow",
      headers: { "user-agent": "TrackerHealthCheck/1.0" },
      signal: AbortSignal.timeout(8000),
    });
    status = response.status;
    const html = (await response.text()).slice(0, 400_000);
    scriptFound = /rv\.js/i.test(html);
    keyFound = Boolean(key && html.includes(key));
    const versionMatch = html.match(/rv\.js[^"']*[?&]v=(\d+)/i);
    version = versionMatch?.[1] ?? null;

    if (!response.ok) {
      category = "server_error";
      detail = `The page returned HTTP ${response.status}.`;
    } else if (!scriptFound) {
      category = "blocked";
      detail = "No rv.js script tag was found in the HTML we received.";
    } else if (!keyFound) {
      category = "invalid_site_key";
      detail = "The script is present but the data-key does not match this website's key.";
    } else {
      detail = "Snippet and site key found on the homepage.";
    }
  } catch (error) {
    category = "blocked";
    detail = `Could not load ${url}: ${(error as Error).message}`;
  }

  await supabaseAdmin.from("klout_site_diagnostics").upsert({
    site_id: siteId,
    last_check_at: new Date().toISOString(),
    checked_url: url,
    script_found: scriptFound,
    key_found: keyFound,
    http_status: status,
    error_category: category,
    detail: sanitizeDetail(detail),
    observed_hostname: hostnameOf(url),
    tracker_version: version,
  });

  return {
    rateLimited: false as const,
    checkedUrl: url,
    scriptFound,
    keyFound,
    httpStatus: status,
    category,
    detail: sanitizeDetail(detail),
  };
}

/** Push a synthetic event through the real collector, flagged as diagnostic. */
export async function runTestEvent(db: DB, siteId: string, origin: string) {
  const site = await requireSite(db, siteId);
  const key = await publicKeyFor(db, siteId);
  const { supabaseAdmin } = await import("@/lib/supabase/client.server");

  if (!key) {
    return {
      ok: false as const,
      rateLimited: false as const,
      status: 0,
      message: "This website has no active tracking key yet.",
    };
  }

  const { data: last } = await db
    .from("klout_ingest_log")
    .select("occurred_at")
    .eq("site_id", siteId)
    .eq("is_diagnostic", true)
    .order("occurred_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (
    last?.occurred_at &&
    Date.now() - new Date(last.occurred_at).getTime() < TEST_EVENT_COOLDOWN_MS
  ) {
    return { ok: false as const, rateLimited: true as const, status: 429, message: "Wait 30 seconds between test events." };
  }

  const host = site.allowed_hosts?.[0] ?? site.domain ?? hostnameOf(origin) ?? "localhost";
  const stamp = Date.now().toString(36);
  let status = 0;
  let message = "";

  try {
    const response = await fetch(`${origin}/api/public/collect`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: /^https?:\/\//.test(host) ? host : `https://${host}`,
      },
      body: JSON.stringify({
        key,
        vid: `diagnostic-${stamp}`,
        sid: `diagnostic-${stamp}`,
        eid: `diagnostic-${stamp}`,
        type: "custom",
        name: "tracker_test",
        path: "/__diagnostic",
        diag: true,
        v: "3",
      }),
      signal: AbortSignal.timeout(8000),
    });
    status = response.status;
    const payload = (await response.json().catch(() => ({}))) as { error?: string };
    message = response.ok
      ? "Test event accepted by the collector. It is excluded from analytics."
      : `Collector rejected the test event: ${payload.error ?? response.statusText}`;
  } catch (error) {
    message = `Could not reach the collector: ${(error as Error).message}`;
    await logIngest(supabaseAdmin, {
      siteId,
      accepted: false,
      status: 0,
      isDiagnostic: true,
      eventType: "custom",
      path: "/__diagnostic",
      errorCategory: "blocked",
      detail: message,
    });
  }

  return { ok: status >= 200 && status < 300, rateLimited: false as const, status, message };
}
