/**
 * Server-only ingestion helpers. Never imported by client code.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/lib/supabase/types";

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
const MAX_BUCKETS = 5_000;
export function rateLimit(key: string, limit: number, windowMs = 60_000): boolean {
  const now = Date.now();
  // Long-lived workers would otherwise keep a bucket per key for ever.
  if (buckets.size > MAX_BUCKETS) {
    for (const [k, b] of buckets) if (b.resetAt < now) buckets.delete(k);
  }
  const bucket = buckets.get(key);
  if (!bucket || bucket.resetAt < now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  bucket.count += 1;
  return bucket.count <= limit;
}

/**
 * Reduce anything host-shaped — a full URL, an origin, a bare hostname, a
 * pasted "https://example.com/" — to a comparable registrable host.
 *
 * `www.` is stripped deliberately: a site served on both the apex and the www
 * hostname is one website, and treating them as different hosts is the single
 * most common reason a correctly installed snippet gets rejected.
 */
export function normalizeHost(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim().toLowerCase();
  if (!trimmed) return null;
  let host: string;
  try {
    host = new URL(trimmed.includes("://") ? trimmed : `https://${trimmed}`).hostname;
  } catch {
    host = trimmed
      .replace(/^[a-z][a-z0-9+.-]*:\/\//, "")
      .replace(/[/?#].*$/, "")
      .replace(/:\d+$/, "");
  }
  host = host.replace(/\.$/, "").replace(/^www\./, "");
  return host || null;
}

export function hostAllowed(allowed: string[], origin: string | null): boolean {
  if (allowed.length === 0) return true; // not configured yet -> accept, surfaced in UI
  const host = normalizeHost(origin);
  if (!host) return false;
  return allowed.some((entry) => {
    const a = normalizeHost(entry);
    if (!a) return false;
    return host === a || host.endsWith(`.${a}`);
  });
}

/**
 * Traffic we must never count as a person: search crawlers, link unfurlers,
 * uptime checkers, headless browsers and scripted HTTP clients.
 *
 * Bots do run JavaScript (Googlebot renders pages, previewers execute inline
 * scripts), so without this filter a quiet site can show more "visitors" than
 * it has readers, and every downstream rate — bounce, conversion, RPV — is
 * computed against an inflated denominator.
 */
const BOT_UA =
  /(bot\b|bot\/|[a-z]bot|robot|crawl|spider|scrap(?:er|y)|slurp|archiver|feedfetcher|mediapartners|facebookexternalhit|whatsapp|telegrambot|discordbot|slackbot|linkedinbot|twitterbot|embedly|quora link preview|skypeuripreview|redditbot|applebot|petalbot|yandex(?:bot|images|mobilebot|metrika)|baiduspider|duckduckbot|semrush|ahrefs|mj12|dotbot|serpstat|screaming frog|lighthouse|pagespeed|gtmetrix|pingdom|uptimerobot|statuscake|site24x7|checkly|headlesschrome|phantomjs|puppeteer|playwright|selenium|cypress|python-requests|aiohttp|curl\/|wget|axios\/|node-fetch|undici|okhttp|java\/|go-http-client|libwww-perl|httpclient|postmanruntime|insomnia|prerender|prtg|newrelicpinger|datadog)/i;

export function isBotUserAgent(ua: string | null | undefined): boolean {
  if (!ua) return false; // every real browser sends one; absence alone is not proof
  return BOT_UA.test(ua);
}

/** Friendly names for the automated clients people most often need to recognise. */
const BOT_NAMES: [RegExp, string][] = [
  [/googlebot|google-inspectiontool|storebot-google/i, "Googlebot"],
  [/adsbot-google|mediapartners-google/i, "Google Ads bot"],
  [/bingbot|bingpreview/i, "Bingbot"],
  [/applebot/i, "Applebot"],
  [/yandex/i, "Yandex"],
  [/baiduspider/i, "Baidu"],
  [/duckduckbot/i, "DuckDuckGo"],
  [/petalbot/i, "PetalBot"],
  [/gptbot|chatgpt-user|oai-searchbot/i, "OpenAI"],
  [/claudebot|claude-user|anthropic/i, "Anthropic"],
  [/perplexity/i, "Perplexity"],
  [/bytespider/i, "ByteDance"],
  [/ahrefs/i, "Ahrefs"],
  [/semrush/i, "Semrush"],
  [/mj12bot/i, "Majestic"],
  [/dotbot/i, "Moz"],
  [/twitterbot/i, "X link preview"],
  [/facebookexternalhit|meta-externalagent/i, "Meta link preview"],
  [/whatsapp/i, "WhatsApp preview"],
  [/telegrambot/i, "Telegram preview"],
  [/discordbot/i, "Discord preview"],
  [/slackbot/i, "Slack preview"],
  [/linkedinbot/i, "LinkedIn preview"],
  [/lighthouse|pagespeed/i, "Lighthouse"],
  [/uptimerobot|pingdom|statuscake|site24x7|checkly|datadog|newrelicpinger/i, "Uptime monitor"],
  [/headlesschrome/i, "Headless Chrome"],
  [/puppeteer|playwright|selenium|cypress|phantomjs/i, "Browser automation"],
  [/python|aiohttp|curl\/|wget|axios\/|node-fetch|undici|okhttp|java\/|go-http-client|libwww/i, "Script / HTTP client"],
];

/**
 * Name the automated client behind a request, or null for a person.
 * `webdriver` is the browser's own automation flag (navigator.webdriver), which
 * catches headless traffic that disguises its user agent as a normal browser.
 */
export function botName(ua: string | null | undefined, webdriver = false): string | null {
  if (ua && BOT_UA.test(ua)) {
    for (const [re, name] of BOT_NAMES) if (re.test(ua)) return name;
    return "Other crawler";
  }
  return webdriver ? "Automated browser" : null;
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
  const host = normalizeHost(referrer);
  if (host) {
    const self = normalizeHost(selfHost);
    // Match on a label boundary: a bare `endsWith` makes `notexample.com` look
    // like a self-referral from `example.com` and silently reports it direct.
    const isSelf = Boolean(self) && (host === self || host.endsWith(`.${self}`));
    if (!isSelf) {
      return { source: host, medium: "referral", campaign: null, term: null, content: null };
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
    .from("klout_usage_counters")
    .select("id, event_count, purchase_count")
    .eq("workspace_id", workspaceId)
    .eq("period_month", period)
    .maybeSingle();
  if (data) {
    await admin
      .from("klout_usage_counters")
      .update({
        event_count: Number(data.event_count) + events,
        purchase_count: Number(data.purchase_count) + purchases,
        updated_at: new Date().toISOString(),
      })
      .eq("id", data.id);
  } else {
    await admin
      .from("klout_usage_counters")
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
