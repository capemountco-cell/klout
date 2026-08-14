import { z } from "zod";

/** Input contract for an attribution trace request. */
export const traceInput = z.object({
  siteIds: z.array(z.string().uuid()).min(1).max(50),
  from: z.string(),
  to: z.string(),
  model: z.enum(["first_touch", "last_non_direct"]),
  target: z.union([
    z.object({ kind: z.literal("total") }),
    z.object({
      kind: z.literal("dimension"),
      dimension: z.enum(["source", "campaign", "landing"]),
      key: z.string().max(300),
    }),
  ]),
  page: z.number().int().min(1).max(200).default(1),
});
