// Server-only admin client: bypasses RLS. Never import from client code; load
// inside handlers with `await import("@/lib/supabase/client.server")`.
import { createClient } from "@supabase/supabase-js";

import { SECRET_ENV, SUPABASE_URL, keyedFetch } from "./config";
import type { Database } from "./types";

function create() {
  const key = process.env[SECRET_ENV];
  if (!key) {
    const message = `Missing ${SECRET_ENV}. Add a fillsign secret key to the project's secrets.`;
    console.error(`[Supabase] ${message}`);
    throw new Error(message);
  }
  return createClient<Database>(SUPABASE_URL, key, {
    global: { fetch: keyedFetch(key) },
    auth: { storage: undefined, persistSession: false, autoRefreshToken: false },
  });
}

let instance: ReturnType<typeof create> | undefined;

export const supabaseAdmin = new Proxy({} as ReturnType<typeof create>, {
  get(_, prop, receiver) {
    if (!instance) instance = create();
    return Reflect.get(instance, prop, receiver);
  },
});
