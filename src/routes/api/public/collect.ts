import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

import {
  botName,
  corsHeaders,
  hostAllowed,
  json,
  normalizeHost,
  normalizeSource,
  rateLimit,
} from "@/lib/ingest.server";
import { hostnameOf, logIngest } from "@/lib/tracker.server";
import { countryFrom, parseUserAgent } from "@/lib/ua.server";

const EVENT_TYPES = [
  "pageview",
  "custom",
  "identify",
  "engagement",
  "error",
  "vital",
  "share",
] as const;

const payloadSchema = z.object({
  key: z.string().min(6).max(120),
  vid: z.string().min(6).max(80),
  sid: z.string().min(6).max(80),
  eid: z.string().min(6).max(80),
  type: z.enum(EVENT_TYPES),
  /** Tracker script version. Absent on pre-v3 snippets, which stay supported. */
  v: z.string().max(20).optional().nullable(),
  /** Synthetic diagnostic ping: validated end to end, never stored as analytics. */
  diag: z.boolean().optional(),
  /** navigator.webdriver: the browser reports it is being driven by automation. */
  wd: z.boolean().optional(),
  name: z.string().max(120).optional().nullable(),
  path: z.string().max(512).optional().nullable(),
  href: z.string().max(1024).optional().nullable(),
  title: z.string().max(200).optional().nullable(),
  referrer: z.string().max(1024).optional().nullable(),
  externalId: z.string().max(200).optional().nullable(),
  device: z.enum(["mobile", "tablet", "desktop"]).optional(),
  viewport: z.string().max(40).optional().nullable(),
  returning: z.boolean().optional(),
  duration: z.number().int().min(0).max(86_400).optional(),
  props: z.record(z.string(), z.unknown()).optional(),
  utm: z
    .object({
      source: z.string().max(120).nullable().optional(),
      medium: z.string().max(120).nullable().optional(),
      campaign: z.string().max(160).nullable().optional(),
      term: z.string().max(160).nullable().optional(),
      content: z.string().max(160).nullable().optional(),
    })
    .nullable()
    .optional(),
});

/** Best-effort site lookup so even malformed requests can be explained. */
async function siteIdForKey(
  admin: Awaited<typeof import("@/lib/supabase/client.server")>["supabaseAdmin"],
  key: unknown,
): Promise<string | null> {
  if (typeof key !== "string" || key.length < 6 || key.length > 120) return null;
  const { data } = await admin
    .from("klout_tracking_keys")
    .select("site_id")
    .eq("public_key", key)
    .maybeSingle();
  return data?.site_id ?? null;
}

type Admin = Awaited<typeof import("@/lib/supabase/client.server")>["supabaseAdmin"];

type KeyInfo = {
  site_id: string;
  revoked_at: string | null;
  sites: { id: string; workspace_id: string; allowed_hosts: string[]; domain: string | null };
} | null;

/**
 * Tracking keys almost never change, yet every event used to look one up.
 * A short per-instance cache removes that round trip from the hot path; a
 * revoked key or edited allow-list takes effect within a minute.
 */
const KEY_TTL_MS = 60_000;
const keyCache = new Map<string, { at: number; row: KeyInfo }>();
async function lookupKey(admin: Admin, key: string): Promise<KeyInfo> {
  const hit = keyCache.get(key);
  if (hit && Date.now() - hit.at < KEY_TTL_MS) return hit.row;
  const { data } = await admin
    .from("klout_tracking_keys")
    .select("site_id, revoked_at, sites:klout_sites!inner(id, workspace_id, allowed_hosts, domain)")
    .eq("public_key", key)
    .maybeSingle();
  const row = (data as unknown as KeyInfo) ?? null;
  if (keyCache.size > 2_000) keyCache.clear();
  keyCache.set(key, { at: Date.now(), row });
  return row;
}

export const Route = createFileRoute("/api/public/collect")({
  server: {
    handlers: {
      OPTIONS: async () => new Response(null, { status: 204, headers: corsHeaders }),
      POST: async ({ request }) => {
        const originHost =
          hostnameOf(request.headers.get("origin")) ??
          hostnameOf(request.headers.get("referer"));

        // The tracker sends text/plain so browsers skip the CORS preflight;
        // parse the body ourselves rather than trusting the content type.
        let raw: unknown;
        try {
          raw = JSON.parse(await request.text());
        } catch {
          return json({ error: "invalid json" }, 400);
        }
        const parsed = payloadSchema.safeParse(raw);

        const { supabaseAdmin } = await import("@/lib/supabase/client.server");

        if (!parsed.success) {
          const candidate = (raw as { key?: unknown } | null)?.key;
          const siteId = await siteIdForKey(supabaseAdmin, candidate);
          if (siteId) {
            const issue = parsed.error.issues[0];
            const missing = issue?.code === "invalid_type" && issue.message.includes("expected");
            const badType = issue?.path?.[0] === "type";
            await logIngest(supabaseAdmin, {
              siteId,
              accepted: false,
              status: 400,
              hostname: originHost,
              errorCategory: badType
                ? "unsupported_event_type"
                : missing
                  ? "missing_field"
                  : "malformed_event",
              detail: `${issue?.path?.join(".") ?? "payload"}: ${issue?.message ?? "invalid"}`,
            });
          }
          return json({ error: "invalid payload" }, 400);
        }
        const body = parsed.data;
        const version = body.v ?? null;
        const diagnostic = body.diag === true;

        if (!rateLimit(`collect:${body.key}`, 1200)) {
          const siteId = await siteIdForKey(supabaseAdmin, body.key);
          if (siteId) {
            await logIngest(supabaseAdmin, {
              siteId,
              accepted: false,
              status: 429,
              hostname: originHost,
              eventType: body.type,
              path: body.path ?? null,
              trackerVersion: version,
              errorCategory: "rate_limited",
              detail: "More than 1200 events in one minute for this key.",
            });
          }
          return json({ error: "rate limited" }, 429);
        }

        const keyRow = await lookupKey(supabaseAdmin, body.key);

        if (!keyRow || keyRow.revoked_at) {
          if (keyRow?.site_id) {
            await logIngest(supabaseAdmin, {
              siteId: keyRow.site_id,
              accepted: false,
              status: 404,
              hostname: originHost,
              eventType: body.type,
              trackerVersion: version,
              errorCategory: "invalid_site_key",
              detail: "This tracking key has been revoked.",
            });
          }
          return json({ error: "unknown key" }, 404);
        }
        const site = keyRow.sites;

        const origin = request.headers.get("origin");

        const observedHost = originHost ?? hostnameOf(body.href);

        if (!hostAllowed(site.allowed_hosts ?? [], origin ?? body.href ?? null)) {
          await logIngest(supabaseAdmin, {
            siteId: site.id,
            accepted: false,
            status: 403,
            isDiagnostic: diagnostic,
            hostname: observedHost,
            eventType: body.type,
            path: body.path ?? null,
            trackerVersion: version,
            errorCategory: "domain_mismatch",
            detail: `Events came from ${observedHost ?? "an unknown host"}. Allowed: ${(site.allowed_hosts ?? []).join(", ") || "(none configured)"}`,
          });
          return json({ error: "host not allowed" }, 403);
        }

        const attribution = normalizeSource(body.utm ?? null, body.referrer ?? null, site.domain);
        const path = (body.path ?? "/").slice(0, 512);
        const userAgent = request.headers.get("user-agent");
        const { browser, os } = parseUserAgent(userAgent);
        const country = countryFrom(request.headers);
        const viewport = body.viewport ?? null;

        // ---- diagnostic ping ----------------------------------------------
        // Validated by the exact same pipeline (schema, key, host, rate limit)
        // then stopped here: no visitor, session, event, purchase or usage row
        // is written, so production analytics can never see it.
        if (diagnostic) {
          await logIngest(supabaseAdmin, {
            siteId: site.id,
            accepted: true,
            status: 200,
            isDiagnostic: true,
            hostname: observedHost,
            eventType: body.type,
            path,
            trackerVersion: version,
            detail: "Synthetic test event — excluded from all analytics.",
          });
          return json({ ok: true, diagnostic: true });
        }

        // ---- bot filter --------------------------------------------------
        // Crawlers, link unfurlers, uptime checks and headless browsers do run
        // our script. Counting them as people inflates visitors and skews every
        // rate derived from that denominator, so they are dropped before any
        // visitor, session, event or usage row is written — but still logged,
        // so the debugger can explain the gap between requests and analytics.
        const referrerHost = normalizeHost(body.referrer ?? null);
        const bot = botName(userAgent, body.wd === true);
        if (bot) {
          // Record *which* automation it was, from where, on which page: that is
          // what turns an unexplained traffic spike into an answer.
          await logIngest(supabaseAdmin, {
            siteId: site.id,
            accepted: false,
            status: 200,
            hostname: observedHost,
            eventType: body.type,
            path,
            trackerVersion: version,
            errorCategory: "bot_filtered",
            detail: `${bot} — excluded from analytics.`,
            botName: bot,
            country,
            referrerHost,
            browser,
            os,
          });
          return json({ ok: true, filtered: "bot" });
        }

        // ---- one atomic write: visitor, session, event, counters, usage ----
        const { data: result, error: ingestError } = await supabaseAdmin.rpc("klout_ingest", {
          _site_id: site.id,
          _workspace_id: site.workspace_id,
          _e: {
            vid: body.vid,
            sid: body.sid,
            eid: body.eid,
            type: body.type,
            name: body.name ?? null,
            path,
            title: body.title ?? null,
            referrer: body.referrer ?? null,
            referrer_host: referrerHost,
            external_id: body.type === "identify" ? (body.externalId ?? null) : null,
            device: body.device ?? null,
            viewport,
            returning: body.returning ?? null,
            duration: body.duration ?? null,
            props: (body.props ?? {}) as never,
            source: attribution.source,
            medium: attribution.medium,
            campaign: attribution.campaign,
            term: attribution.term,
            content: attribution.content,
            browser,
            os,
            country,
            hostname: observedHost,
            version,
          },
        });

        if (ingestError) {
          await logIngest(supabaseAdmin, {
            siteId: site.id,
            accepted: false,
            status: 500,
            hostname: observedHost,
            eventType: body.type,
            path,
            trackerVersion: version,
            errorCategory: "server_error",
            detail: ingestError.message,
          });
          return json({ error: "event rejected" }, 500);
        }

        const duplicate = Boolean((result as { duplicate?: boolean } | null)?.duplicate);
        return json({ ok: true, duplicate });

      },
    },
  },
});
