// Looks up Google positions through serper.dev.
//
// POST {}              the hourly schedule: checks keywords that are due
// POST { keywordId }   a signed-in member asking for one keyword now
//
// The Serper key lives only here, as the KLOUT_SERPER_API_KEY secret.
import { createClient } from "npm:@supabase/supabase-js@2";
import { findDomain, type Organic } from "./rank.ts";

// Google's top 100: ten pages, one Serper credit each. Serper no longer returns
// more than a page per request, so stop at the first page that has the site.
const PAGES = 10;
declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void };
const URL_ = Deno.env.get("SUPABASE_URL")!;
const cors = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "POST, OPTIONS",
  "access-control-allow-headers": "authorization, apikey, content-type, x-client-info",
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...cors } });

type Job = { id: string; keyword: string; domain: string; country: string; language: string };

async function searchPage(key: string, job: Job, page: number): Promise<Organic[]> {
  const res = await fetch("https://google.serper.dev/search", {
    method: "POST",
    headers: { "X-API-KEY": key, "content-type": "application/json" },
    body: JSON.stringify({ q: job.keyword, gl: job.country, hl: job.language, page }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) {
    await res.body?.cancel();
    if (res.status === 401 || res.status === 403) throw new Error("Serper rejected the API key");
    throw new Error(`Google search failed (${res.status})`);
  }
  const data = await res.json();
  return Array.isArray(data.organic) ? data.organic : [];
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return reply({ error: "method not allowed" }, 405);

  const key = Deno.env.get("KLOUT_SERPER_API_KEY")?.trim();
  if (!key) return reply({ error: "Rank checks need a Serper API key", code: "no_key" }, 503);

  const body = await req.json().catch(() => ({}));
  const keywordId: string | null = typeof body?.keywordId === "string" ? body.keywordId : null;
  const admin = createClient(URL_, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  if (keywordId) {
    // Ask the database as the caller, so row-level security decides access.
    const asUser = createClient(URL_, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { authorization: req.headers.get("authorization") ?? "" } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data } = await asUser.from("klout_keywords").select("id").eq("id", keywordId).maybeSingle();
    if (!data) return reply({ error: "keyword not found" }, 404);
  }

  const { data: jobs, error } = await admin.rpc("klout_claim_keywords", {
    _keyword_id: keywordId, _limit: keywordId ? 1 : 25, _credits: PAGES,
  });
  if (error) return reply({ error: "could not load keywords" }, 500);

  let checked = 0;
  let failed = 0;
  const run = async (job: Job) => {
    let used = 0;
    let seen = 0;
    let row: Record<string, unknown> = {};
    try {
      for (let page = 1; page <= PAGES; page++) {
        used++;
        const results = await searchPage(key, job, page);
        const at = findDomain(results, job.domain);
        if (at >= 0) {
          row = { _position: seen + at + 1, _url: results[at].link, _title: results[at].title };
          seen += results.length;
          break;
        }
        seen += results.length;
        if (results.length === 0) break;
      }
      if (seen === 0) throw new Error("Google returned no results");
      checked++;
    } catch (e) {
      failed++;
      row = { _error: e instanceof Error ? e.message : "Search failed" };
    }
    const { error } = await admin.rpc("klout_record_rank", {
      _keyword_id: job.id, _position: null, _url: null, _title: null, _error: null,
      _depth: seen, _refund: PAGES - used, ...row,
    });
    if (error) console.error("record", error.message);
  };
  const queue = [...((jobs ?? []) as Job[])];
  const work = Promise.all(Array.from({ length: 8 }, async () => {
    for (let job = queue.shift(); job; job = queue.shift()) await run(job);
  }));
  // The schedule doesn't wait for an answer; a member asking for a check does.
  if (!keywordId) {
    EdgeRuntime.waitUntil(work);
    return reply({ claimed: jobs?.length ?? 0 }, 202);
  }
  await work;
  return reply({ checked, failed, claimed: jobs?.length ?? 0 });
});
