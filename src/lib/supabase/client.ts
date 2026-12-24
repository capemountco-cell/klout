import { createClient } from "@supabase/supabase-js";

import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL, keyedFetch } from "./config";
import type { Database } from "./types";

function create() {
  return createClient<Database>(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
    global: { fetch: keyedFetch(SUPABASE_PUBLISHABLE_KEY) },
    auth: {
      storage: typeof window !== "undefined" ? localStorage : undefined,
      // fillsign hosts several apps; a Klout-specific key keeps their sessions apart.
      storageKey: "klout-auth",
      persistSession: true,
      autoRefreshToken: true,
    },
  });
}

let instance: ReturnType<typeof create> | undefined;

export const supabase = new Proxy({} as ReturnType<typeof create>, {
  get(_, prop, receiver) {
    if (!instance) instance = create();
    return Reflect.get(instance, prop, receiver);
  },
});
