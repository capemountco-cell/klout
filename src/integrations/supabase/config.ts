/**
 * Klout's own Supabase project ("Atom").
 *
 * Both values are public by design (row-level security is what protects the
 * data), so they live in code. They are deliberately not read from SUPABASE_URL
 * and friends: Lovable injects those for its built-in Cloud database, which
 * Klout no longer uses.
 */
export const SUPABASE_URL = "https://tbwbcxacblsasjcxqwqh.supabase.co";
export const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_358lwN0wj3hVUt9L3-qgag_zWBstiWk";
