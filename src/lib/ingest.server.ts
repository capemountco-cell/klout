/**
 * Server-only ingestion helpers. Never imported by client code.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/integrations/supabase/types";

export const SESSION_WINDOW_MS = 30 * 60 * 1000;

export async function sha256Hex(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export function randomToken(prefix: string): string {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  const body = Array.from(bytes)
    .map((b) => b.toString(36).padStart(2, "0"))
    .join("")
    .slice(0, 32);
  return `${prefix}_${body}`;
}

/** Very small fixed-window limiter, per worker instance. Best-effort only. */
const buckets = new Map<string, { count: number; resetAt: number }>();
export function rateLimit(key: string, limit: number, windowMs = 60_000): boolean {
  const now = Date.now();
  const bucket = buckets.get(key);
  if (!bucket || bucket.resetAt < now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  bucket.count += 1;
  return bucket.count <= limit;
}

export function hostAllowed(allowed: string[], origin: string | null): boolean {
  if (allowed.length === 0) return true; // not configured yet -> accept, surfaced in UI
  if (!origin) return false;
  let host: string;
  try {
    host = new URL(origin).hostname.toLowerCase();
  } catch {
    return false;
  }
  return allowed.some((entry) => {
    const a = entry.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/$/, "");
    if (!a) return false;
    return host === a || host.endsWith(`.${a}`);
  });
}

export function normalizeSource(
  utm: {
    source?: string | null | undefined;
    medium?: string | null | undefined;
    campaign?: string | null | undefined;
    term?: string | null | undefined;
    content?: string | null | undefined;
  } | null,
  referrer: string | null,
  selfHost: string | null,
) {
  const source = utm?.source?.trim() || null;
  const medium = utm?.medium?.trim() || null;
  if (source) {
    return {
      source,
      medium: medium ?? "unknown",
      campaign: utm?.campaign?.trim() || null,
      term: utm?.term?.trim() || null,
      content: utm?.content?.trim() || null,
    };
  }
  if (referrer) {
    try {
      const host = new URL(referrer).hostname.replace(/^www\./, "");
      if (!selfHost || !host.endsWith(selfHost.replace(/^www\./, ""))) {
        return { source: host, medium: "referral", campaign: null, term: null, content: null };
      }
    } catch {
      /* ignore malformed referrer */
    }
  }
  return { source: "direct", medium: "none", campaign: null, term: null, content: null };
}

export function isDirectSource(source: string | null | undefined): boolean {
  return !source || source.toLowerCase() === "direct";
}

export type Admin = SupabaseClient<Database>;

export async function bumpUsage(admin: Admin, workspaceId: string, events: number, purchases: number) {
  const month = new Date();
  const period = `${month.getUTCFullYear()}-${String(month.getUTCMonth() + 1).padStart(2, "0")}-01`;

  const { data } = await admin
    .from("usage_counters")
    .select("id, event_count, purchase_count")
    .eq("workspace_id", workspaceId)
    .eq("period_month", period)
    .maybeSingle();
  if (data) {
    await admin
      .from("usage_counters")
      .update({
        event_count: Number(data.event_count) + events,
        purchase_count: Number(data.purchase_count) + purchases,
        updated_at: new Date().toISOString(),
      })
      .eq("id", data.id);
  } else {
    await admin
      .from("usage_counters")
      .insert({ workspace_id: workspaceId, period_month: period, event_count: events, purchase_count: purchases });
  }
}

export const corsHeaders: Record<string, string> = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "POST, OPTIONS",
  "access-control-allow-headers": "content-type, authorization, x-revenue-secret",
  "access-control-max-age": "86400",
};

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...corsHeaders },
  });
}
