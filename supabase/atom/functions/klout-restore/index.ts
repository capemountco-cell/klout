// First sign-in for accounts copied from Klout's old Lovable Cloud database.
//
// PIN hashes were deliberately not copied. A copied account has no password and
// carries app_metadata.klout_legacy; the first time its owner signs in, this
// checks the handle + PIN against the old project and, only if that accepts
// them, sets the same PIN here and clears the flag. Every other account is
// refused, so this can never reset an existing PIN.
//
// Delete this function (and its call in src/routes/auth.tsx) once the copied
// accounts have signed in; it needs the old Cloud database to be running.
import { createClient } from "npm:@supabase/supabase-js@2";

// Public values: they shipped in every build of the old site.
const OLD_URL = "https://wjuqnoenlavezbcaefrg.supabase.co";
const OLD_KEY = "sb_publishable_Ss0G7FL3cGU0dK0NEECE6g_0OHFMQh8";

const cors = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "POST, OPTIONS",
  "access-control-allow-headers": "authorization, apikey, content-type, x-client-info",
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...cors },
  });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return reply({ error: "method not allowed" }, 405);

  const body = await req.json().catch(() => null);
  const handle = typeof body?.handle === "string" ? body.handle : "";
  const pin = typeof body?.pin === "string" ? body.pin : "";
  if (!/^[a-z0-9-]{3,32}$/.test(handle) || !/^\d{6}$/.test(pin)) {
    return reply({ error: "invalid handle or PIN" }, 400);
  }
  const email = `${handle}@device.local`;
  const options = { auth: { persistSession: false, autoRefreshToken: false } };

  const old = createClient(OLD_URL, OLD_KEY, options);
  const { data: signedIn } = await old.auth.signInWithPassword({ email, password: pin });
  if (!signedIn?.user) return reply({ error: "no match" }, 401);
  await old.auth.signOut({ scope: "local" });

  const admin = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    options,
  );
  const { data: found } = await admin.auth.admin.getUserById(signedIn.user.id);
  const user = found?.user;
  if (!user || user.email !== email || user.app_metadata?.klout_legacy !== true) {
    return reply({ error: "no match" }, 401);
  }
  const { error } = await admin.auth.admin.updateUserById(user.id, {
    password: pin,
    app_metadata: { klout_legacy: false },
  });
  return error ? reply({ error: "could not restore" }, 500) : reply({ ok: true });
});
