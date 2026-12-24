import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

import { corsHeaders, json, rateLimit } from "@/lib/ingest.server";

/**
 * Protected server-to-server revenue endpoint.
 *
 * POST /api/public/revenue
 * Header: x-revenue-secret: <site secret>   (never shipped to browsers)
 * Body:   { orderId, amountMinor, currency, externalCustomerId?, anonId?, occurredAt? }
 */
const bodySchema = z.object({
  key: z.string().min(6).max(120),
  orderId: z.string().min(1).max(200),
  amountMinor: z.number().int().min(0).max(1_000_000_000),
  currency: z.string().length(3),
  externalCustomerId: z.string().max(200).optional().nullable(),
  anonId: z.string().max(80).optional().nullable(),
  occurredAt: z.string().datetime().optional().nullable(),
});

export const Route = createFileRoute("/api/public/revenue")({
  server: {
    handlers: {
      OPTIONS: async () => new Response(null, { status: 204, headers: corsHeaders }),
      POST: async ({ request }) => {
        const secret = request.headers.get("x-revenue-secret");
        if (!secret) return json({ error: "missing secret" }, 401);

        let raw: unknown;
        try {
          raw = await request.json();
        } catch {
          return json({ error: "invalid json" }, 400);
        }
        const parsed = bodySchema.safeParse(raw);
        if (!parsed.success)
          return json({ error: "invalid payload", details: parsed.error.issues }, 400);
        const body = parsed.data;

        if (!rateLimit(`revenue:${body.key}`, 120)) return json({ error: "rate limited" }, 429);

        // The database checks the key and the revenue secret (by hash), dedupes
        // on the order id, attributes the sale and counts usage in one step.
        const { supabasePublic } = await import("@/lib/supabase/client.public");
        const { data, error } = await supabasePublic.rpc("klout_record_purchase", {
          _key: body.key,
          _secret: secret,
          _p: {
            order_id: body.orderId,
            amount_minor: body.amountMinor,
            currency: body.currency,
            external_customer_id: body.externalCustomerId ?? null,
            anon_id: body.anonId ?? null,
            occurred_at: body.occurredAt ?? null,
          },
        });
        if (error) return json({ error: "purchase rejected" }, 500);
        const { status = 200, ...rest } = (data ?? {}) as { status?: number } & Record<
          string,
          unknown
        >;
        return json(rest, status);
      },
    },
  },
});
