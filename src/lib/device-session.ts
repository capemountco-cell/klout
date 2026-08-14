import { supabase } from "@/integrations/supabase/client";

/**
 * No-account access model: every browser gets an anonymous session automatically.
 * A workspace can optionally be "claimed" with a handle + PIN so it can be
 * restored on another device. No email is ever required.
 */

export const PIN_LENGTH = 6;

export function normalizeHandle(handle: string): string {
  return handle
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, "");
}

/** Handles are turned into a synthetic, non-deliverable address for auth only. */
export function handleToEmail(handle: string): string {
  return `${normalizeHandle(handle)}@device.local`;
}

export function isValidHandle(handle: string): boolean {
  const h = normalizeHandle(handle);
  return h.length >= 3 && h.length <= 32;
}

export function isValidPin(pin: string): boolean {
  return new RegExp(`^\\d{${PIN_LENGTH}}$`).test(pin);
}

/** Returns the current session, creating an anonymous one when needed. */
export async function ensureSession() {
  const { data } = await supabase.auth.getSession();
  if (data.session) return data.session;
  const { data: created, error } = await supabase.auth.signInAnonymously();
  if (error) throw error;
  return created.session;
}
