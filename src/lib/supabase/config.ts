/**
 * Klout's database: the `klout_*` tables in the Atom Supabase project.
 *
 * Klout deliberately does not use Lovable Cloud. Lovable regenerates
 * `src/integrations/supabase/*` whenever Cloud changes, so the clients live
 * here instead and nothing in that folder is imported by the app.
 *
 * The URL and publishable key are public by design (they ship to every
 * browser). Klout needs no secret key: privileged work happens inside
 * Supabase, in klout_* database functions.
 */
export const SUPABASE_URL = "https://tbwbcxacblsasjcxqwqh.supabase.co";
export const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_358lwN0wj3hVUt9L3-qgag_zWBstiWk";

function isNewApiKey(value: string): boolean {
  return value.startsWith("sb_publishable_") || value.startsWith("sb_secret_");
}

/** New-style keys are opaque, not JWTs: send them as `apikey`, never as a bearer. */
export function keyedFetch(key: string): typeof fetch {
  return (input, init) => {
    const headers = new Headers(
      typeof Request !== "undefined" && input instanceof Request ? input.headers : undefined,
    );
    if (init?.headers) new Headers(init.headers).forEach((v, k) => headers.set(k, v));
    if (isNewApiKey(key) && headers.get("Authorization") === `Bearer ${key}`) {
      headers.delete("Authorization");
    }
    headers.set("apikey", key);
    return fetch(input, { ...init, headers });
  };
}
