// Finds posts on X that mention a phrase, through getxapi.com.
//
// POST {}             the schedule: searches phrases that are due
// POST { termId }     a signed-in member asking for one phrase now
//
// The API keys live only here, as secrets. The first one with credit is used.
// Each page of about 20 posts costs $0.001.
import { createClient } from "npm:@supabase/supabase-js@2";
import { type Post, reachedKnown, searchQuery, toPost } from "./posts.ts";

declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void };
const URL_ = Deno.env.get("SUPABASE_URL")!;
const cors = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "POST, OPTIONS",
  "access-control-allow-headers": "authorization, apikey, content-type, x-client-info",
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...cors } });

const KEYS = ["KLOUT_GETXAPI_KEY", "GETXAPI_KEY", "TWITTER_GETXAPI_KEY"];

type Job = { id: string; term: string; newest: string | null; since: string; pages: number };

async function searchPage(keys: string[], q: string, cursor: string | null) {
  const params = new URLSearchParams({ q, product: "Latest", ...(cursor ? { cursor } : {}) });
  const search = (key: string) =>
    fetch(`https://api.getxapi.com/twitter/tweet/advanced_search?${params}`, {
      headers: { authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(20_000),
    });
  let res = await search(keys[0]);
  // Refused or out of credit: move on to the next key for the rest of this search.
  while ([401, 402, 403].includes(res.status) && keys.length > 1) {
    await res.body?.cancel();
    keys.shift();
    res = await search(keys[0]);
  }
  if (!res.ok) {
    await res.body?.cancel();
    if (res.status === 401 || res.status === 403) throw new Error("GetXAPI rejected the API key");
    if (res.status === 402) throw new Error("GetXAPI is out of credits");
    throw new Error(`X search failed (${res.status})`);
  }
  return await res.json();
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return reply({ error: "method not allowed" }, 405);

  const keys = KEYS.map((name) => Deno.env.get(name)?.trim()).filter((k): k is string => !!k);
  if (keys.length === 0) return reply({ error: "X mentions need a GetXAPI key", code: "no_key" }, 503);

  const body = await req.json().catch(() => ({}));
  const termId: string | null = typeof body?.termId === "string" ? body.termId : null;
  const auth = { persistSession: false, autoRefreshToken: false };
  const admin = createClient(URL_, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth });

  if (termId) {
    // Ask the database as the caller, so row-level security decides access.
    const asUser = createClient(URL_, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { authorization: req.headers.get("authorization") ?? "" } }, auth,
    });
    const { data } = await asUser.from("klout_mention_terms").select("id").eq("id", termId).maybeSingle();
    if (!data) return reply({ error: "phrase not found" }, 404);
  }

  const { data: jobs, error } = await admin.rpc("klout_claim_mentions", { _term_id: termId, _limit: termId ? 1 : 25 });
  if (error) return reply({ error: "could not load phrases" }, 500);

  let saved = 0;
  let failure: string | null = null;
  const run = async (job: Job) => {
    const posts: Post[] = [];
    const mine = [...keys];
    let used = 0;
    let problem: string | null = null;
    try {
      const q = searchQuery(job.term, job.since);
      let cursor: string | null = null;
      while (used < job.pages) {
        used++;
        const data = await searchPage(mine, q, cursor);
        const page = (Array.isArray(data.tweets) ? data.tweets : []).map(toPost).filter((p: Post | null) => p !== null) as Post[];
        posts.push(...page);
        cursor = data.has_more && data.next_cursor ? String(data.next_cursor) : null;
        if (!cursor || page.length === 0 || reachedKnown(page, job.newest)) break;
      }
    } catch (e) {
      problem = e instanceof Error ? e.message : "X search failed";
      // Pages that did arrive are worth keeping.
      if (posts.length > 0) problem = null;
      else failure = problem;
    }
    const { data, error } = await admin.rpc("klout_record_mentions", {
      _term_id: job.id, _posts: posts, _error: problem, _refund: job.pages - used,
    });
    if (error) {
      console.error("record", error.message);
      failure = "could not save posts";
    } else saved += data ?? 0;
  };
  const queue = [...((jobs ?? []) as Job[])];
  const work = Promise.all(Array.from({ length: 5 }, async () => {
    for (let job = queue.shift(); job; job = queue.shift()) await run(job);
  }));
  // The schedule doesn't wait for an answer; a member asking does.
  if (!termId) {
    EdgeRuntime.waitUntil(work);
    return reply({ claimed: jobs?.length ?? 0 }, 202);
  }
  await work;
  return failure ? reply({ error: failure }, 502) : reply({ saved, claimed: jobs?.length ?? 0 });
});
