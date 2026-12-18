import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

import type { PortfolioDaily } from "./portfolio.server";

export const getPortfolio = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ siteIds: z.array(z.string().uuid()).min(1).max(200) }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const p = await import("./portfolio.server");
    const src = await import("./sources.server");
    const split = await src.splitSites(context.supabase, data.siteIds);
    if (split.ga.length === 0) return p.loadPortfolio(context.supabase, data.siteIds);

    const g = await import("./ga4-reports.server");
    const [ga, legacy] = await Promise.all([
      src.withGa(
        split.ga,
        (run) => g.gaPortfolio(run, split.ga),
        (notice) =>
          split.ga.map((site) => p.emptyPortfolioSite(site.siteId, site.currency, notice.message)),
      ),
      p.loadPortfolio(context.supabase, split.legacy),
    ]);
    return p.orderLike(data.siteIds, [...ga, ...legacy]);
  });

export const getPortfolioRange = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        siteIds: z.array(z.string().uuid()).min(1).max(200),
        from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const p = await import("./portfolio.server");
    const src = await import("./sources.server");
    const split = await src.splitSites(context.supabase, data.siteIds);
    if (split.ga.length === 0) {
      return p.loadPortfolioRange(context.supabase, data.siteIds, data.from, data.to);
    }

    const g = await import("./ga4-reports.server");
    const [ga, legacy] = await Promise.all([
      src
        .withGa<PortfolioDaily[] | null>(
          split.ga,
          (run) => g.gaPortfolioRange(run, split.ga, data.from, data.to),
          () => null,
        )
        // Not connected: zero-filled series so the comparison chart still aligns.
        .then((rows) => rows ?? g.gaPortfolioRange(g.EMPTY_RUNNER, split.ga, data.from, data.to)),
      p.loadPortfolioRange(context.supabase, split.legacy, data.from, data.to),
    ]);
    return p.orderLike(data.siteIds, [...ga, ...legacy]);
  });
