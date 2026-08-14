import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

import { parseViewConfig, type SavedPortfolioView } from "./portfolio-views";

const configSchema = z.record(z.string(), z.unknown());

function toView(row: {
  id: string;
  name: string;
  config: unknown;
  updated_at: string;
}): SavedPortfolioView {
  return {
    id: row.id,
    name: row.name,
    config: parseViewConfig(row.config),
    updatedAt: row.updated_at,
  };
}

export const listPortfolioViews = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ workspaceId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { data: rows, error } = await context.supabase
      .from("portfolio_views")
      .select("id, name, config, updated_at")
      .eq("workspace_id", data.workspaceId)
      .order("created_at", { ascending: true });
    if (error) throw new Error(error.message);
    return (rows ?? []).map(toView);
  });

export const savePortfolioView = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        id: z.string().uuid().optional(),
        workspaceId: z.string().uuid(),
        name: z.string().trim().min(1).max(80),
        config: configSchema,
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const config = JSON.parse(JSON.stringify(parseViewConfig(data.config)));
    if (data.id) {
      const { data: row, error } = await context.supabase
        .from("portfolio_views")
        .update({ name: data.name, config })
        .eq("id", data.id)
        .select("id, name, config, updated_at")
        .single();
      if (error) throw new Error(error.message);
      return toView(row);
    }
    const { data: row, error } = await context.supabase
      .from("portfolio_views")
      .insert({
        workspace_id: data.workspaceId,
        user_id: context.userId,
        name: data.name,
        config,
      })
      .select("id, name, config, updated_at")
      .single();
    if (error) throw new Error(`${error.message} [ws=${data.workspaceId} uid=${context.userId}]`);
    return toView(row);
  });

export const deletePortfolioView = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ id: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.from("portfolio_views").delete().eq("id", data.id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });
