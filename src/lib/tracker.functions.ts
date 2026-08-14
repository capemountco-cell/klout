import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";

import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

/** Version of the shipped public/rv.js snippet. */
export const TRACKER_VERSION = "3";

const siteInput = z.object({ siteId: z.string().uuid() });

export const getTrackerHealth = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => siteInput.parse(input))
  .handler(async ({ data, context }) => {
    const t = await import("./tracker-health.server");
    return t.loadTrackerHealth(context.supabase, data.siteId);
  });

export const listIngestLog = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        siteId: z.string().uuid(),
        outcome: z.enum(["all", "accepted", "rejected"]).default("all"),
        eventType: z.string().max(40).default("all"),
        errorCategory: z.string().max(40).default("all"),
        hours: z.number().int().min(1).max(168).default(24),
        limit: z.number().int().min(1).max(100).default(40),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const t = await import("./tracker-health.server");
    return t.loadIngestLog(context.supabase, data);
  });

export const checkInstallation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => siteInput.parse(input))
  .handler(async ({ data, context }) => {
    const t = await import("./tracker-health.server");
    return t.runInstallationCheck(context.supabase, data.siteId);
  });

export const sendTestEvent = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => siteInput.parse(input))
  .handler(async ({ data, context }) => {
    const t = await import("./tracker-health.server");
    const origin = new URL(getRequest().url).origin;
    return t.runTestEvent(context.supabase, data.siteId, origin);
  });
