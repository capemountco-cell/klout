// Creates a Klout handle + PIN account, pre-confirmed.
//
// fillsign's auth is shared by several apps, with anonymous sign-ins off and
// email confirmation on. Klout never asks for an email, so it creates its
// users here, where Supabase supplies the service role key to the function
// itself — the key never has to be copied into Klout's own hosting.
import { createClient } from "npm:@supabase/supabase-js@2";

const PIN = /^\d{6}$/;
const cors = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "POST, OPTIONS",
  "access-control-allow-headers": "authorization, apikey, content-type, x-client-info",
};

function reply(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...cors },
  });
}

function normalizeHandle(handle: string) {
  return handle.trim().toLowerCase().replace(/[^a-z0-9-]/g, "");
}

// Best-effort, per instance: slows down handle enumeration and bulk sign-ups.
const recent: number[] = [];
function allow(limit = 30, windowMs = 60_000) {
  const now = Date.now();
  while (recent.length && now - recent[0] > windowMs) recent.shift();
  if (recent.length >= limit) return false;
  recent.push(now);
  return true;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return reply({ error: "method not allowed" }, 405);

  let body: { handle?: unknown; pin?: unknown };
  try {
    body = await req.json();
  } catch {
    return reply({ error: "invalid json" }, 400);
  }
  const handle = typeof body.handle === "string" ? normalizeHandle(body.handle) : "";
  const pin = typeof body.pin === "string" ? body.pin : "";
  if (handle.length < 3 || handle.length > 32) {
    return reply({ error: "Handle must be 3–32 letters, numbers or hyphens" }, 400);
  }
  if (!PIN.test(pin)) return reply({ error: "PIN must be exactly 6 digits" }, 400);
  if (!allow()) return reply({ error: "Too many sign-ups right now — try again in a minute" }, 429);

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { error } = await admin.auth.admin.createUser({
    email: `${handle}@device.local`,
    password: pin,
    email_confirm: true,
    user_metadata: { display_name: handle, app: "klout" },
  });
  if (error) {
    const taken = /already|registered|exists/i.test(error.message);
    return reply(
      { error: taken ? "That handle is taken — try another, or sign in" : "Could not create the account" },
      taken ? 409 : 500,
    );
  }
  return reply({ handle });
});
