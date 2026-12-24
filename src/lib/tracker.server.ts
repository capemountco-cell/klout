/**
 * Server-only tracker diagnostics helpers.
 *
 * Everything written here is a sanitized diagnostic record: no secrets, no
 * auth headers, no IP addresses, no emails, no customer identifiers and never
 * a raw payload. Diagnostic rows are stored in `ingest_log` and are never read
 * by any analytics query.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/lib/supabase/types";

type DB = SupabaseClient<Database>;

/** Stable, actionable rejection reasons surfaced in the debugger. */
export const ERROR_CATEGORIES = [
  "invalid_site_key",
  "domain_mismatch",
  "malformed_event",
  "duplicate_event",
  "rate_limited",
  "missing_field",
  "unsupported_event_type",
  "server_error",
  "blocked",
  "bot_filtered",
] as const;

export type ErrorCategory = (typeof ERROR_CATEGORIES)[number];

export const ERROR_LABELS: Record<ErrorCategory, string> = {
  invalid_site_key: "Invalid site key",
  domain_mismatch: "Domain mismatch",
  malformed_event: "Malformed event",
  duplicate_event: "Duplicate event",
  rate_limited: "Rate limited",
  missing_field: "Missing required field",
  unsupported_event_type: "Unsupported event type",
  server_error: "Ingestion/server error",
  blocked: "Suspected CSP, CORS or network blockage",
  bot_filtered: "Filtered bot traffic",
};

export const ERROR_FIXES: Record<ErrorCategory, string> = {
  invalid_site_key:
    "The snippet is using a key this workspace does not own, or the key was revoked. Copy the current snippet from Tracker health and reinstall it.",
  domain_mismatch:
    "Events arrived from a hostname that is not in the site's allowed hosts. Add the observed hostname to the site settings.",
  malformed_event:
    "The request body did not match the tracker schema. This usually means a custom integration is posting hand-written JSON.",
  duplicate_event:
    "The same event id was sent more than once. It was ignored on purpose, so no data was lost.",
  rate_limited:
    "Too many events arrived in one minute from this key. Batch or throttle custom event calls.",
  missing_field:
    "A required field (key, visitor, session or event id) was absent from the request.",
  unsupported_event_type:
    "The event type is not one this pipeline accepts. Use pageview, custom, identify, engagement, error or vital.",
  server_error: "Ingestion failed on our side. Retry, and if it persists send a test event.",
  blocked:
    "The browser never reached the collector. Check your Content-Security-Policy `connect-src`, ad blockers, and that the script URL is same-origin or CORS-allowed.",
  bot_filtered:
    "Crawlers, link previewers, uptime checks and headless browsers ran your snippet. They are deliberately excluded so visitors, bounce rate and conversion stay honest. Nothing to fix.",
};

/** Keep only characters that can never carry a secret or personal detail. */
export function sanitizeDetail(value: string | null | undefined, max = 160): string | null {
  if (!value) return null;
  return value
    .replace(/[A-Za-z0-9+/=_-]{32,}/g, "[redacted]")
    .replace(/[^\s\w.,:;()/*+#?&%-]/g, "")
    .slice(0, max);
}

export function hostnameOf(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    return new URL(value).hostname.toLowerCase();
  } catch {
    return null;
  }
}

export type IngestLogEntry = {
  accepted?: boolean;
  status?: number;
  isDiagnostic?: boolean;
  eventType?: string | null;
  path?: string | null;
  errorCategory?: ErrorCategory | null;
  detail?: string | null;
  hostname?: string | null;
  trackerVersion?: string | null;
  botName?: string | null;
  country?: string | null;
  referrerHost?: string | null;
  browser?: string | null;
  os?: string | null;
};

/**
 * A sanitized ingest-log row, shaped for the database functions that write it
 * (klout_collect, klout_log_for_key, klout_log_for_site).
 */
export function logRow(entry: IngestLogEntry) {
  return {
    accepted: entry.accepted ?? false,
    is_diagnostic: entry.isDiagnostic ?? false,
    status: entry.status ?? 0,
    event_type: entry.eventType ?? null,
    path: entry.path ? entry.path.slice(0, 256) : null,
    error_category: entry.errorCategory ?? null,
    detail: sanitizeDetail(entry.detail ?? null),
    hostname: entry.hostname ? entry.hostname.slice(0, 200) : null,
    tracker_version: entry.trackerVersion ? entry.trackerVersion.slice(0, 20) : null,
    bot_name: entry.botName ?? null,
    country: entry.country ?? null,
    referrer_host: entry.referrerHost ? entry.referrerHost.slice(0, 200) : null,
    browser: entry.browser ?? null,
    os: entry.os ?? null,
  };
}

/** Log against a site the signed-in caller can see. Best-effort only. */
export async function logIngest(db: DB, siteId: string, entry: IngestLogEntry): Promise<void> {
  try {
    await db.rpc("klout_log_for_site", { _site_id: siteId, _l: logRow(entry) });
  } catch {
    /* diagnostics are advisory only */
  }
}

// ------------------------------------------------------------------- health

export type TrackerStatus = "connected" | "quiet" | "needs_attention" | "not_installed";

export const STATUS_LABELS: Record<TrackerStatus, string> = {
  connected: "Connected",
  quiet: "Quiet",
  needs_attention: "Needs attention",
  not_installed: "Not installed",
};

export type HealthInput = {
  everReceived: boolean;
  lastEventAt: string | null;
  acceptedLast24h: number;
  rejectedLast24h: number;
  /** Automated traffic dropped on purpose. Never a fault of the install. */
  botFilteredLast24h?: number;
  topRejection: ErrorCategory | null;
  diagnostic: {
    lastCheckAt: string | null;
    scriptFound: boolean;
    keyFound: boolean;
    errorCategory: ErrorCategory | null;
  } | null;
  now?: number;
};

export type HealthVerdict = {
  status: TrackerStatus;
  explanation: string;
  nextSteps: string[];
};

const QUIET_AFTER_MS = 24 * 60 * 60 * 1000;

/**
 * Passive recency plus active diagnostics. A low-traffic site with a healthy
 * install is "Quiet" — never "needs attention" purely for being quiet.
 */
export function classifyTracker(input: HealthInput): HealthVerdict {
  const now = input.now ?? Date.now();
  const diag = input.diagnostic;

  const botFiltered = input.botFilteredLast24h ?? 0;

  if (!input.everReceived && input.rejectedLast24h === 0) {
    const checkedAndMissing = diag?.lastCheckAt && !diag.scriptFound;
    // Bot traffic proves the snippet runs, so this is a live install with no
    // human visitors yet — not a missing one.
    if (botFiltered > 0 && !checkedAndMissing) {
      return {
        status: "quiet",
        explanation: `The snippet is running — ${botFiltered.toLocaleString()} automated request${botFiltered === 1 ? "" : "s"} reached us in the last 24 hours — but no human visitors have been recorded yet.`,
        nextSteps: [
          "Open the page yourself and refresh Tracker health to confirm a real visit lands.",
          "Bot traffic is filtered on purpose, so it never appears in your analytics.",
        ],
      };
    }
    return {
      status: "not_installed",
      explanation: checkedAndMissing
        ? "We loaded your homepage and could not find the tracker script tag."
        : "No events have ever reached this site.",
      nextSteps: [
        "Copy the snippet and paste it into the <head> of every page.",
        "Publish the change, then run Check installation.",
        "Still nothing? Send a test event to confirm the collector is reachable.",
      ],
    };
  }

  const rejectionHeavy =
    input.rejectedLast24h > 0 &&
    (input.acceptedLast24h === 0 || input.rejectedLast24h >= input.acceptedLast24h);

  if (rejectionHeavy) {
    const category = input.topRejection;
    return {
      status: "needs_attention",
      explanation: category
        ? `${ERROR_LABELS[category]}: ${input.rejectedLast24h.toLocaleString()} event${input.rejectedLast24h === 1 ? "" : "s"} were rejected in the last 24 hours.`
        : `${input.rejectedLast24h.toLocaleString()} events were rejected in the last 24 hours.`,
      nextSteps: category
        ? [ERROR_FIXES[category], "Open the recent events debugger to see which requests failed."]
        : ["Open the recent events debugger to see which requests failed."],
    };
  }

  if (diag?.lastCheckAt && diag.scriptFound && !diag.keyFound) {
    return {
      status: "needs_attention",
      explanation: "The tracker script is on your homepage but it carries a different site key.",
      nextSteps: [
        "Replace the installed snippet with the one shown below so the data-key matches.",
      ],
    };
  }

  const lastMs = input.lastEventAt ? new Date(input.lastEventAt).getTime() : 0;
  if (input.acceptedLast24h > 0 || (lastMs && now - lastMs < QUIET_AFTER_MS)) {
    return {
      status: "connected",
      explanation: `${input.acceptedLast24h.toLocaleString()} event${input.acceptedLast24h === 1 ? "" : "s"} accepted in the last 24 hours.`,
      nextSteps: [],
    };
  }

  const days = lastMs ? Math.floor((now - lastMs) / 86_400_000) : null;
  return {
    status: "quiet",
    explanation:
      days === null
        ? "The tracker is installed but has not reported recently."
        : `The install looks healthy — the last event arrived ${days} day${days === 1 ? "" : "s"} ago. Low-traffic sites are often simply quiet.`,
    nextSteps: [
      "If you expect traffic, run Check installation to confirm the script is still on the page.",
      "Send a test event to prove the pipeline end to end.",
    ],
  };
}
