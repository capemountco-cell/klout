// Lets a signed-in Klout device account choose its own handle + PIN.
//
// The app starts every install on a private, randomly named account. fillsign
// confirms email changes by email, which these addresses cannot receive, so
// the change is made here for the caller's own account and nobody else's.
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "POST, OPTIONS",
  "access-control-allow-headers": "authorization, apikey, content-type, x-client-info",
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...cors } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return reply({ error: "method not allowed" }, 405);

  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer /i, "");
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data } = await admin.auth.getUser(token);
  const user = data?.user;
  if (!user) return reply({ error: "Sign in first" }, 401);
  // fillsign holds other apps' users too: only touch Klout's.
  if (!user.email?.endsWith("@device.local") || user.user_metadata?.app !== "klout") {
    return reply({ error: "Not a Klout account" }, 403);
  }

  const body = await req.json().catch(() => ({}));
  const handle = String(body?.handle ?? "").trim().toLowerCase().replace(/[^a-z0-9-]/g, "");
  const pin = String(body?.pin ?? "");
  if (handle.length < 3 || handle.length > 32) return reply({ error: "Handle must be 3–32 letters, numbers or hyphens" }, 400);
  if (!/^\d{6}$/.test(pin)) return reply({ error: "PIN must be exactly 6 digits" }, 400);

  const { data: taken } = await admin.rpc("klout_handle_taken", { _handle: handle, _except: user.id });
  if (taken) return reply({ error: "That handle is taken — try another" }, 409);

  const { error } = await admin.auth.admin.updateUserById(user.id, {
    email: `${handle}@device.local`,
    password: pin,
    email_confirm: true,
    user_metadata: { ...user.user_metadata, display_name: handle },
  });
  if (error) return reply({ error: "Could not save your handle" }, 500);
  return reply({ handle });
});
