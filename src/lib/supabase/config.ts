/**
 * Klout's database: the `klout_*` tables in the fillsign Supabase project.
 *
 * Klout deliberately does not use Lovable Cloud. Lovable regenerates
 * `src/integrations/supabase/*` whenever Cloud changes, so the clients live
 * here instead and nothing in that folder is imported by the app.
 *
 * The URL and publishable key are public by design (they ship to every
 * browser). Klout needs no secret key: privileged work happens inside
 * Supabase, in klout_* database functions and the klout-account Edge Function.
 */
export const SUPABASE_URL = "https://qxicmbqqyedtggaowvrr.supabase.co";
export const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_2DraoIRP7pOVEWa6syJeFQ_iA6qyw5M";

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
