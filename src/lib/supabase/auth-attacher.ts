import { createMiddleware } from "@tanstack/react-start";

import { supabase } from "./client";

// Registered globally in src/start.ts so every serverFn RPC carries the token.
export const attachSupabaseAuth = createMiddleware({ type: "function" }).client(
  async ({ next }) => {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    return next({ headers: token ? { Authorization: `Bearer ${token}` } : {} });
  },
);
