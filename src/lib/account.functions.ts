import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { PIN_LENGTH, handleToEmail, isValidHandle, normalizeHandle } from "./device-session";

/**
 * Create a handle + PIN account.
 *
 * Klout's database lives in a Supabase project shared with other apps, where
 * anonymous sign-ins are off and new emails must be confirmed. Neither fits a
 * no-email product, and changing them would change every app in the project,
 * so the account is created here with the admin API and pre-confirmed. The
 * browser then signs in with the same handle and PIN.
 */
export const createAccount = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) =>
    z
      .object({
        handle: z.string().trim().min(3).max(32),
        pin: z.string().regex(new RegExp(`^\\d{${PIN_LENGTH}}$`)),
      })
      .parse(input),
  )
  .handler(async ({ data }) => {
    if (!isValidHandle(data.handle)) throw new Error("Handle must be 3–32 letters, numbers or hyphens");
    const { rateLimit } = await import("./ingest.server");
    if (!rateLimit("create-account", 30)) throw new Error("Too many sign-ups right now — try again in a minute");

    const { supabaseAdmin } = await import("./supabase/client.server");
    const handle = normalizeHandle(data.handle);
    const { error } = await supabaseAdmin.auth.admin.createUser({
      email: handleToEmail(handle),
      password: data.pin,
      email_confirm: true,
      user_metadata: { display_name: handle, app: "klout" },
    });
    if (error) {
      const taken = /already|registered|exists/i.test(error.message);
      throw new Error(taken ? "That handle is taken — try another, or sign in" : error.message);
    }
    return { handle };
  });
