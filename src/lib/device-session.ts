import { supabase } from "@/lib/supabase/client";

/**
 * Access model: a workspace is opened with a handle + PIN. No email is ever
 * required — the handle maps to a synthetic, non-deliverable address used only
 * by Supabase auth.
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

/** The current session, or null when this browser has not signed in yet. */
export async function currentSession() {
  const { data } = await supabase.auth.getSession();
  return data.session ?? null;
}

export function handleFromEmail(email: string | null | undefined): string | null {
  return email?.endsWith("@device.local") ? email.slice(0, -"@device.local".length) : null;
}
