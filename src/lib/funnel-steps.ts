import { z } from "zod";

/** Shared schema for a single funnel step, used by every write path. */
export const stepSchema = z.object({
  kind: z.enum(["path", "event"]).default("path"),
  operator: z.enum(["equals", "contains", "starts_with", "regex"]).default("equals"),
  value: z.string().trim().min(1).max(400),
  label: z.string().trim().max(80).optional(),
});

export type StepInput = z.infer<typeof stepSchema>;

/** Reject an unsafe or invalid regex before it can reach the funnel engine. */
export function assertValidSteps(steps: StepInput[]): void {
  steps.forEach((s, i) => {
    if (s.operator !== "regex") return;
    if (s.value.length > 200) throw new Error(`Step ${i + 1}: regex is too long.`);
    try {
      new RegExp(s.value);
    } catch (error) {
      throw new Error(`Step ${i + 1}: invalid regular expression — ${(error as Error).message}`);
    }
  });
}
