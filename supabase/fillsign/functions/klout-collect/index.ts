// Klout's public tracking endpoints, so tracking works without the website.
//
//   GET  /rv.js     the tracker script
//   POST /collect   events from the tracker
//   POST /revenue   server-to-server purchases (x-revenue-secret header)
//
// Bundled by build.sh with the same parsing code the website uses. All
// decisions (key, allowed host, revenue secret) are made by the database.
import { botName, corsHeaders, json, normalizeHost, normalizeSource, rateLimit } from "../../../../src/lib/ingest.server";
import { hostnameOf, logRow } from "../../../../src/lib/tracker.server";
import { countryFrom, parseUserAgent } from "../../../../src/lib/ua.server";
import tracker from "../../../../public/rv.js" with { type: "text" };
import zones from "./zones.json";

declare const Deno: { env: { get(k: string): string | undefined }; serve(h: (r: Request) => Promise<Response>): void };

const BASE = Deno.env.get("SUPABASE_URL")!;
const KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
// Same script as the website's, pointed here. It also reports the browser's time
// zone: Supabase passes on no country, and a zone gives one without using the IP.
const SCRIPT = tracker
  .replace('(SELF_ORIGIN || location.origin) + "/api/public/collect"', JSON.stringify(`${BASE}/functions/v1/klout-collect/collect`))
  .replace("payload.key = KEY;", "payload.key = KEY; try { payload.tz = Intl.DateTimeFormat().resolvedOptions().timeZone; } catch (e) {}");
const TYPES = ["pageview", "custom", "identify", "engagement", "error", "vital", "share"];

type Obj = Record<string, unknown>;

async function rpc(name: string, args: Obj): Promise<Obj> {
  const res = await fetch(`${BASE}/rest/v1/rpc/${name}`, {
    method: "POST",
    headers: { apikey: KEY, authorization: `Bearer ${KEY}`, "content-type": "application/json" },
    body: JSON.stringify(args),
  });
  if (!res.ok) throw new Error(`${name} ${res.status}`);
  const text = await res.text();
  return text ? (JSON.parse(text) ?? {}) : {};
}

const id = (v: unknown, max = 80): v is string => typeof v === "string" && v.length >= 6 && v.length <= max;
const text = (v: unknown, max: number) => (typeof v === "string" && v ? v.slice(0, max) : null);

async function collect(req: Request): Promise<Response> {
  // Safari sends the word "null" when the page has a no-referrer policy. That
  // isn't a website, so fall back to the address the page reports.
  const sent = req.headers.get("origin");
  const origin = sent === "null" ? null : sent;
  const originHost = hostnameOf(origin) ?? hostnameOf(req.headers.get("referer"));
  const rawText = await req.text();
  if (rawText.length > 32_000) return json({ error: "payload too large" }, 413);
  let b: Obj;
  try {
    b = JSON.parse(rawText);
  } catch {
    return json({ error: "invalid json" }, 400);
  }
  if (!b || typeof b !== "object" || !id(b.key, 120)) return json({ error: "invalid payload" }, 400);
  const key = b.key;
  const log = (entry: Parameters<typeof logRow>[0]) =>
    rpc("klout_log_for_key", { _key: key, _l: logRow({ hostname: originHost, ...entry }) }).catch(() => undefined);

  if (!rateLimit(`collect:${key}`, 1200)) {
    await log({ status: 429, errorCategory: "rate_limited", detail: "More than 1200 events in one minute for this key." });
    return json({ error: "rate limited" }, 429);
  }
  const type = String(b.type);
  if (!TYPES.includes(type)) {
    await log({ status: 400, errorCategory: "unsupported_event_type", detail: "type: not supported" });
    return json({ error: "invalid payload" }, 400);
  }
  if (!id(b.vid) || !id(b.sid) || !id(b.eid)) {
    await log({ status: 400, errorCategory: "missing_field", detail: "vid, sid and eid are required" });
    return json({ error: "invalid payload" }, 400);
  }

  const href = text(b.href, 1024);
  const referrer = text(b.referrer, 1024);
  const host = originHost ?? hostnameOf(href);
  const path = text(b.path, 512) ?? "/";
  const version = text(b.v, 20);
  const ua = req.headers.get("user-agent");
  const { browser, os } = parseUserAgent(ua);
  const country = countryFrom(req.headers) ?? (zones as Record<string, string>)[String(b.tz)] ?? null;
  const referrerHost = normalizeHost(referrer);
  const u = b.utm && typeof b.utm === "object" ? (b.utm as Obj) : null;
  const source = normalizeSource(
    u && { source: text(u.source, 120), medium: text(u.medium, 120), campaign: text(u.campaign, 160), term: text(u.term, 160), content: text(u.content, 160) },
    referrer,
    host,
  );
  const duration = Number.isInteger(b.duration) ? Math.min(Math.max(b.duration as number, 0), 86_400) : null;

  try {
    const { status = 200, ...rest } = await rpc("klout_collect", {
      _key: key,
      _host: origin ?? href ?? "",
      _diag: b.diag === true,
      _bot: botName(ua, b.wd === true),
      _l: logRow({ hostname: host, eventType: type, path, trackerVersion: version, country, referrerHost, browser, os }),
      _e: {
        vid: b.vid, sid: b.sid, eid: b.eid, type, name: text(b.name, 120), path, title: text(b.title, 200),
        referrer, referrer_host: referrerHost, external_id: type === "identify" ? text(b.externalId, 200) : null,
        device: ["mobile", "tablet", "desktop"].includes(String(b.device)) ? b.device : null,
        viewport: text(b.viewport, 40), returning: typeof b.returning === "boolean" ? b.returning : null,
        duration, props: b.props && typeof b.props === "object" && !Array.isArray(b.props) ? b.props : {},
        ...source, browser, os, country, hostname: host, version,
      },
    });
    return json(rest, status as number);
  } catch {
    await log({ status: 500, eventType: type, path, errorCategory: "server_error", detail: "event rejected" });
    return json({ error: "event rejected" }, 500);
  }
}

async function revenue(req: Request): Promise<Response> {
  const secret = req.headers.get("x-revenue-secret");
  if (!secret) return json({ error: "missing secret" }, 401);
  const b = (await req.json().catch(() => null)) as Obj | null;
  const amount = b?.amountMinor;
  if (
    !b || !id(b.key, 120) || typeof b.orderId !== "string" || !b.orderId || b.orderId.length > 200 ||
    !Number.isInteger(amount) || (amount as number) < 0 || (amount as number) > 1_000_000_000 ||
    typeof b.currency !== "string" || !/^[a-z]{3}$/i.test(b.currency) ||
    (b.occurredAt != null && Number.isNaN(Date.parse(String(b.occurredAt))))
  ) return json({ error: "invalid payload" }, 400);
  if (!rateLimit(`revenue:${b.key}`, 120)) return json({ error: "rate limited" }, 429);
  try {
    const { status = 200, ...rest } = await rpc("klout_record_purchase", {
      _key: b.key,
      _secret: secret,
      _p: {
        order_id: b.orderId, amount_minor: amount, currency: b.currency,
        external_customer_id: text(b.externalCustomerId, 200), anon_id: text(b.anonId, 80), occurred_at: b.occurredAt ?? null,
      },
    });
    return json(rest, status as number);
  } catch {
    return json({ error: "purchase rejected" }, 500);
  }
}

Deno.serve(async (req) => {
  const route = new URL(req.url).pathname.split("/").pop();
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders });
  if (req.method === "GET" && route === "rv.js") {
    return new Response(SCRIPT, {
      headers: { ...corsHeaders, "content-type": "application/javascript; charset=utf-8", "cache-control": "public, max-age=3600" },
    });
  }
  if (req.method === "POST" && route === "collect") return collect(req);
  if (req.method === "POST" && route === "revenue") return revenue(req);
  return json({ error: "not found" }, 404);
});
