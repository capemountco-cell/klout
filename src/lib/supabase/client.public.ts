// Server-side client with only the public key. Everything it may do is
// decided by row-level security and the klout_* database functions, which
// check a site key, revenue secret or share token themselves.
import { createClient } from "@supabase/supabase-js";

import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL, keyedFetch } from "./config";
import type { Database } from "./types";

function create() {
  return createClient<Database>(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
    global: { fetch: keyedFetch(SUPABASE_PUBLISHABLE_KEY) },
    auth: { storage: undefined, persistSession: false, autoRefreshToken: false },
  });
}

let instance: ReturnType<typeof create> | undefined;

export const supabasePublic = new Proxy({} as ReturnType<typeof create>, {
  get(_, prop, receiver) {
    if (!instance) instance = create();
    return Reflect.get(instance, prop, receiver);
  },
});
