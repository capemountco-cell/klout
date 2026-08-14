import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { traceInput } from "./attribution-input";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export const explainAttribution = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => traceInput.parse(input))
  .handler(async ({ data, context }) => {
    const { traceAttribution } = await import("./attribution.server");
    return traceAttribution(
      context.supabase,
      { siteIds: data.siteIds, from: data.from, to: data.to, model: data.model },
      data.target as Parameters<typeof traceAttribution>[2],
      data.page,
    );
  });

export type ExplainInput = z.infer<typeof traceInput>;
