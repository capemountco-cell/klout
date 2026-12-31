// Looks up Google positions through serper.dev.
//
// POST {}              the schedule: checks keywords that are due
// POST { keywordId }   a signed-in member asking for one keyword now
//
// The Serper key lives only here, as the KLOUT_SERPER_API_KEY secret.
import { createClient } from "npm:@supabase/supabase-js@2";
import { check, MAX_SEARCHES, type Organic } from "./rank.ts";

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

const NO_CREDITS = "Serper is out of credits";

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

// Serper refuses bursts, so searches start a quarter of a second apart.
let next = 0;
async function turn() {
  const at = Math.max(Date.now(), next);
  next = at + 250;
  await sleep(at - Date.now());
}

async function searchPage(key: string, job: Job, page: number, tries = 5): Promise<Organic[]> {
  await turn();
  const res = await fetch("https://google.serper.dev/search", {
    method: "POST",
    headers: { "X-API-KEY": key, "content-type": "application/json" },
    body: JSON.stringify({ q: job.keyword, gl: job.country, hl: job.language, page }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) {
    const said = await res.json().then((b) => String(b?.message ?? ""), () => "");
    // Another check may be running at the same moment.
    if (res.status === 429 && tries > 1) {
      await sleep(1000 + Math.random() * 1500);
      return searchPage(key, job, page, tries - 1);
    }
    if (res.status === 401 || res.status === 403) throw new Error("Serper rejected the API key");
    // Serper answers 400 for this, like for a malformed search.
    if (/credit/i.test(said)) throw new Error(NO_CREDITS);
    throw new Error(`Google search failed (${res.status}${said ? `: ${said.slice(0, 80)}` : ""})`);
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
    _keyword_id: keywordId, _limit: keywordId ? 1 : 12, _credits: MAX_SEARCHES,
  });
  if (error) return reply({ error: "could not load keywords" }, 500);
  // Nothing claimed means it was checked a moment ago, unless the day's searches are used up.
  if (keywordId && !jobs?.length) {
    const { data: limited } = await admin.rpc("klout_rank_limited", { _keyword_id: keywordId, _credits: MAX_SEARCHES });
    if (limited) return reply({ error: "Today's searches are used up. Checks carry on tomorrow.", code: "limit" }, 429);
  }

  let checked = 0;
  let failed = 0;
  const ids = ((jobs ?? []) as Job[]).map((j) => j.id);
  const { data: last } = await admin.from("klout_keywords").select("id").in("id", ids).not("last_position", "is", null);
  const ranked = new Set((last ?? []).map((k: { id: string }) => k.id));
  const run = async (job: Job) => {
    let used = 0;
    let row: Record<string, unknown> = {};
    try {
      // Counted here as well, so a check that fails half way is charged right.
      const r = await check(async (page) => {
        used++;
        try {
          return await searchPage(key, job, page);
        } catch (e) {
          // Serper doesn't charge for a search it turned down, so the day's limit doesn't either.
          used--;
          throw e;
        }
      }, job.domain, ranked.has(job.id));
      row = { _position: r.found?.position ?? null, _url: r.found?.url ?? null, _title: r.found?.title ?? null, _depth: r.depth, _seen_in: r.seenIn, _searches: r.searches };
      checked++;
    } catch (e) {
      failed++;
      row = { _error: e instanceof Error ? e.message : "Search failed" };
    }
    const { error } = await admin.rpc("klout_record_rank", {
      _keyword_id: job.id, _position: null, _url: null, _title: null, _error: null,
      _depth: 0, _refund: MAX_SEARCHES - used, ...row,
    });
    if (error) console.error("record", error.message);
  };
  const queue = [...((jobs ?? []) as Job[])];
  const work = Promise.all(Array.from({ length: 3 }, async () => {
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
