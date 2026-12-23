import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

import {
  botName,
  corsHeaders,
  json,
  normalizeHost,
  normalizeSource,
  rateLimit,
} from "@/lib/ingest.server";
import { hostnameOf, logRow } from "@/lib/tracker.server";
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

export const Route = createFileRoute("/api/public/collect")({
  server: {
    handlers: {
      OPTIONS: async () => new Response(null, { status: 204, headers: corsHeaders }),
      POST: async ({ request }) => {
        const originHost =
          hostnameOf(request.headers.get("origin")) ?? hostnameOf(request.headers.get("referer"));

        // The tracker sends text/plain so browsers skip the CORS preflight;
        // parse the body ourselves rather than trusting the content type.
        let raw: unknown;
        try {
          raw = JSON.parse(await request.text());
        } catch {
          return json({ error: "invalid json" }, 400);
        }
        const parsed = payloadSchema.safeParse(raw);

        const { supabasePublic: db } = await import("@/lib/supabase/client.public");
        const logForKey = async (key: unknown, entry: Parameters<typeof logRow>[0]) => {
          if (typeof key !== "string" || key.length < 6 || key.length > 120) return;
          await db.rpc("klout_log_for_key", { _key: key, _l: logRow(entry) }).then(
            () => undefined,
            () => undefined,
          );
        };

        if (!parsed.success) {
          const issue = parsed.error.issues[0];
          const missing = issue?.code === "invalid_type" && issue.message.includes("expected");
          const badType = issue?.path?.[0] === "type";
          await logForKey((raw as { key?: unknown } | null)?.key, {
            status: 400,
            hostname: originHost,
            errorCategory: badType
              ? "unsupported_event_type"
              : missing
                ? "missing_field"
                : "malformed_event",
            detail: `${issue?.path?.join(".") ?? "payload"}: ${issue?.message ?? "invalid"}`,
          });
          return json({ error: "invalid payload" }, 400);
        }
        const body = parsed.data;
        const version = body.v ?? null;

        if (!rateLimit(`collect:${body.key}`, 1200)) {
          await logForKey(body.key, {
            status: 429,
            hostname: originHost,
            eventType: body.type,
            path: body.path ?? null,
            trackerVersion: version,
            errorCategory: "rate_limited",
            detail: "More than 1200 events in one minute for this key.",
          });
          return json({ error: "rate limited" }, 429);
        }

        const observedHost = originHost ?? hostnameOf(body.href);
        const path = (body.path ?? "/").slice(0, 512);
        const userAgent = request.headers.get("user-agent");
        const { browser, os } = parseUserAgent(userAgent);
        const country = countryFrom(request.headers);
        const referrerHost = normalizeHost(body.referrer ?? null);
        // Bots run our script too. They are named here and logged by the
        // database (which, country, page) so a spike can be explained, but
        // never become visitors.
        const bot = botName(userAgent, body.wd === true);
        // A referrer on the page's own host is internal navigation; the
        // database also treats the site's configured domain as self.
        const attribution = normalizeSource(body.utm ?? null, body.referrer ?? null, observedHost);

        // One round trip: key, revocation, allowed hosts, diagnostic pings,
        // bot logging and the atomic visitor/session/event write.
        const { data, error } = await db.rpc("klout_collect", {
          _key: body.key,
          _host: request.headers.get("origin") ?? body.href ?? "",
          _diag: body.diag === true,
          _bot: bot as string,
          _l: logRow({
            hostname: observedHost,
            eventType: body.type,
            path,
            trackerVersion: version,
            country,
            referrerHost,
            browser,
            os,
          }),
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
            viewport: body.viewport ?? null,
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

        if (error) {
          await logForKey(body.key, {
            status: 500,
            hostname: observedHost,
            eventType: body.type,
            path,
            trackerVersion: version,
            errorCategory: "server_error",
            detail: error.message,
          });
          return json({ error: "event rejected" }, 500);
        }

        const { status = 200, ...rest } = (data ?? {}) as { status?: number } & Record<
          string,
          unknown
        >;
        return json(rest, status);
      },
    },
  },
});
