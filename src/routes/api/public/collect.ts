import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

import {
  SESSION_WINDOW_MS,
  corsHeaders,
  hostAllowed,
  isBotUserAgent,
  isDirectSource,
  json,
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

/** Event types that count towards billable usage. */
const BILLABLE = new Set(["pageview", "custom", "identify", "share"]);

/** Best-effort site lookup so even malformed requests can be explained. */
async function siteIdForKey(
  admin: Awaited<typeof import("@/integrations/supabase/client.server")>["supabaseAdmin"],
  key: unknown,
): Promise<string | null> {
  if (typeof key !== "string" || key.length < 6 || key.length > 120) return null;
  const { data } = await admin
    .from("tracking_keys")
    .select("site_id")
    .eq("public_key", key)
    .maybeSingle();
  return data?.site_id ?? null;
}

type SessionCounters = {
  id: string;
  view_count: number;
  started_at: string;
  engaged_seconds: number | null;
};

/**
 * Apply one event to an open session.
 *
 * `view_count` and `engaged_seconds` are accumulators, and the read-then-write
 * that produced them lost increments whenever two events for the same session
 * were in flight together — a visitor with several tabs open, or the very
 * common pageview + engagement + vital burst on unload. Pageviews then came out
 * lower than the events table, so totals and the per-page breakdown disagreed.
 * Guarding the write on the values we read turns that into a retry instead.
 */
async function applySessionActivity(
  admin: Awaited<typeof import("@/integrations/supabase/client.server")>["supabaseAdmin"],
  session: SessionCounters,
  event: { nowIso: string; path: string; viewDelta: number; engagedDelta: number },
): Promise<void> {
  const started = new Date(session.started_at).getTime();
  const base = {
    last_activity_at: event.nowIso,
    exit_path: event.path,
    duration_seconds: Math.max(0, Math.round((Date.now() - started) / 1000)),
  };

  if (event.viewDelta === 0 && event.engagedDelta === 0) {
    await admin.from("sessions").update(base).eq("id", session.id);
    return;
  }

  let current = session;
  for (let attempt = 0; attempt < 3; attempt++) {
    const engaged = current.engaged_seconds ?? 0;
    const { data: updated } = await admin
      .from("sessions")
      .update({
        ...base,
        view_count: current.view_count + event.viewDelta,
        engaged_seconds: engaged + event.engagedDelta,
      })
      .eq("id", current.id)
      .eq("view_count", current.view_count)
      .eq("engaged_seconds", engaged)
      .select("id")
      .maybeSingle();
    if (updated) return;

    const { data: fresh } = await admin
      .from("sessions")
      .select("id, view_count, started_at, engaged_seconds")
      .eq("id", current.id)
      .maybeSingle();
    if (!fresh) return;
    current = fresh as SessionCounters;
  }

  // Contention that outlasts three attempts is vanishingly rare; recording the
  // visit without the increment beats dropping the event.
  await admin.from("sessions").update(base).eq("id", current.id);
}

export const Route = createFileRoute("/api/public/collect")({
  server: {
    handlers: {
      OPTIONS: async () => new Response(null, { status: 204, headers: corsHeaders }),
      POST: async ({ request }) => {
        const originHost =
          hostnameOf(request.headers.get("origin")) ??
          hostnameOf(request.headers.get("referer"));

        let raw: unknown;
        try {
          raw = await request.json();
        } catch {
          return json({ error: "invalid json" }, 400);
        }
        const parsed = payloadSchema.safeParse(raw);

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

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

        const { data: keyRow } = await supabaseAdmin
          .from("tracking_keys")
          .select("site_id, revoked_at, sites!inner(id, workspace_id, allowed_hosts, domain)")
          .eq("public_key", body.key)
          .maybeSingle();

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
        const site = keyRow.sites as unknown as {
          id: string;
          workspace_id: string;
          allowed_hosts: string[];
          domain: string | null;
        };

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

        const nowIso = new Date().toISOString();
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
        if (isBotUserAgent(userAgent)) {
          await logIngest(supabaseAdmin, {
            siteId: site.id,
            accepted: false,
            status: 200,
            hostname: observedHost,
            eventType: body.type,
            path,
            trackerVersion: version,
            errorCategory: "bot_filtered",
            detail: "Automated client — excluded from analytics.",
          });
          return json({ ok: true, filtered: "bot" });
        }

        // ---- visitor (first / last touch, direct never overwrites) ----
        const { data: existingVisitor } = await supabaseAdmin
          .from("visitors")
          .select("id, last_source, first_source, country, browser, os")
          .eq("site_id", site.id)
          .eq("anon_id", body.vid)
          .maybeSingle();

        let visitorId = existingVisitor?.id ?? null;
        if (!visitorId) {
          const { data: inserted } = await supabaseAdmin
            .from("visitors")
            .insert({
              site_id: site.id,
              anon_id: body.vid,
              first_seen_at: nowIso,
              last_seen_at: nowIso,
              first_source: attribution.source,
              first_medium: attribution.medium,
              first_campaign: attribution.campaign,
              first_term: attribution.term,
              first_content: attribution.content,
              first_referrer: body.referrer ?? null,
              first_landing_path: path,
              first_touch_at: nowIso,
              last_source: attribution.source,
              last_medium: attribution.medium,
              last_campaign: attribution.campaign,
              last_referrer: body.referrer ?? null,
              last_landing_path: path,
              last_touch_at: nowIso,
              device: body.device ?? null,
              browser,
              os,
              viewport,
              country,
            })
            .select("id")
            .single();
          visitorId = inserted?.id ?? null;
          if (!visitorId) {
            // A concurrent first event (tabs opened together, pageview racing a
            // vital) already created the row. Re-read instead of dropping this
            // event on the floor with a 500.
            const { data: raced } = await supabaseAdmin
              .from("visitors")
              .select("id")
              .eq("site_id", site.id)
              .eq("anon_id", body.vid)
              .maybeSingle();
            visitorId = raced?.id ?? null;
          }
        } else {
          // Direct visits must never overwrite a known non-direct source.
          const overwriteTouch =
            !isDirectSource(attribution.source) || isDirectSource(existingVisitor?.last_source);
          await supabaseAdmin
            .from("visitors")
            .update({
              ...(overwriteTouch
                ? {
                    last_source: attribution.source,
                    last_medium: attribution.medium,
                    last_campaign: attribution.campaign,
                    last_term: attribution.term,
                    last_content: attribution.content,
                    last_referrer: body.referrer ?? null,
                    last_landing_path: path,
                    last_touch_at: nowIso,
                  }
                : {}),
              last_seen_at: nowIso,
              browser: existingVisitor?.browser ?? browser,
              os: existingVisitor?.os ?? os,
              viewport,
              country: existingVisitor?.country ?? country,
            })
            .eq("id", visitorId);
        }
        if (!visitorId) {
          await logIngest(supabaseAdmin, {
            siteId: site.id,
            accepted: false,
            status: 500,
            hostname: observedHost,
            eventType: body.type,
            path,
            trackerVersion: version,
            errorCategory: "server_error",
            detail: "Could not create or read the visitor record for this event.",
          });
          return json({ error: "visitor failed" }, 500);
        }

        // ---- session ----
        const viewDelta = body.type === "pageview" ? 1 : 0;
        const engagedDelta = body.type === "engagement" ? (body.duration ?? 0) : 0;

        const { data: originalSession } = await supabaseAdmin
          .from("sessions")
          .select("id, view_count, started_at, last_activity_at, engaged_seconds")
          .eq("site_id", site.id)
          .eq("session_key", body.sid)
          .maybeSingle();

        const stale =
          !!originalSession &&
          Date.now() - new Date(originalSession.last_activity_at).getTime() > SESSION_WINDOW_MS;

        // A stale session key has to be rotated, but the rotated key must be the
        // same for every event in the same window. Stamping it with Date.now()
        // made each event mint its own session, because the lookup above keeps
        // finding the original (still stale) row — one visitor, dozens of
        // "sessions", and a bounce rate near 100%.
        let sessionKey = body.sid;
        let currentSession = originalSession;
        if (stale) {
          sessionKey = `${body.sid}-${Math.floor(Date.now() / SESSION_WINDOW_MS)}`;
          const { data: rotated } = await supabaseAdmin
            .from("sessions")
            .select("id, view_count, started_at, last_activity_at, engaged_seconds")
            .eq("site_id", site.id)
            .eq("session_key", sessionKey)
            .maybeSingle();
          currentSession = rotated ?? null;
        }

        let sessionId = currentSession?.id ?? null;

        if (!currentSession) {
          const { data: inserted } = await supabaseAdmin
            .from("sessions")
            .upsert(
              {
                site_id: site.id,
                visitor_id: visitorId,
                session_key: sessionKey,
                started_at: nowIso,
                last_activity_at: nowIso,
                landing_path: path,
                exit_path: path,
                referrer: body.referrer ?? null,
                source: attribution.source,
                medium: attribution.medium,
                campaign: attribution.campaign,
                term: attribution.term,
                content: attribution.content,
                device: body.device ?? null,
                browser,
                os,
                viewport,
                country,
                is_returning: body.returning ?? Boolean(existingVisitor),
                view_count: viewDelta,
                engaged_seconds: engagedDelta,
              },
              { onConflict: "site_id,session_key" },
            )
            .select("id")
            .single();
          sessionId = inserted?.id ?? null;
          if (!sessionId) {
            const { data: raced } = await supabaseAdmin
              .from("sessions")
              .select("id")
              .eq("site_id", site.id)
              .eq("session_key", sessionKey)
              .maybeSingle();
            sessionId = raced?.id ?? null;
          }
        }

        // ---- identify (opaque external id only, never an email) ----
        if (body.type === "identify" && body.externalId) {
          await supabaseAdmin
            .from("customers")
            .upsert(
              { site_id: site.id, external_id: body.externalId, visitor_id: visitorId },
              { onConflict: "site_id,external_id", ignoreDuplicates: false },
            );
        }

        // ---- append-only event with idempotency ----
        const { error: eventError } = await supabaseAdmin.from("events").insert({
          site_id: site.id,
          visitor_id: visitorId,
          session_id: sessionId,
          type: body.type,
          name: body.name ?? null,
          path,
          title: body.title ?? null,
          duration_seconds: body.duration ?? null,
          referrer: body.referrer ?? null,
          props: (body.props ?? {}) as never,
          idempotency_key: body.eid,
          occurred_at: nowIso,
        });
        // 23505 = unique_violation: the same event id arrived twice (a retried
        // beacon, a double-fired handler). Matching on the message text alone
        // meant a reworded driver error would be reported as a server failure.
        const duplicate =
          eventError?.code === "23505" || Boolean(eventError?.message.includes("duplicate"));

        // Only after the event is known to be new: a retried beacon that the
        // events table deduped must not still advance the session's view count,
        // or session pageviews drift above the events they are meant to mirror.
        if (currentSession && !duplicate) {
          await applySessionActivity(supabaseAdmin, currentSession, {
            nowIso,
            path,
            viewDelta,
            engagedDelta,
          });
        }

        if (eventError && !duplicate) {
          await logIngest(supabaseAdmin, {
            siteId: site.id,
            accepted: false,
            status: 500,
            hostname: observedHost,
            eventType: body.type,
            path,
            trackerVersion: version,
            errorCategory: "server_error",
            detail: eventError.message,
          });
          return json({ error: "event rejected" }, 500);
        }

        await logIngest(supabaseAdmin, {
          siteId: site.id,
          accepted: !duplicate,
          status: duplicate ? 409 : 200,
          hostname: observedHost,
          eventType: body.type,
          path,
          trackerVersion: version,
          errorCategory: duplicate ? "duplicate_event" : null,
          detail: duplicate ? "Same event id already stored; ignored safely." : null,
        });

        await supabaseAdmin.from("sites").update({ last_event_at: nowIso }).eq("id", site.id);
        if (!duplicate && BILLABLE.has(body.type)) {
          const { bumpUsage } = await import("@/lib/ingest.server");
          await bumpUsage(supabaseAdmin, site.workspace_id, 1, 0);
        }

        return json({ ok: true, duplicate });

      },
    },
  },
});
