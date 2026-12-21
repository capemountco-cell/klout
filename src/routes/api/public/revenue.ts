import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

import { corsHeaders, isDirectSource, json, rateLimit, sha256Hex } from "@/lib/ingest.server";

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
        if (!parsed.success) return json({ error: "invalid payload", details: parsed.error.issues }, 400);
        const body = parsed.data;

        if (!rateLimit(`revenue:${body.key}`, 120)) return json({ error: "rate limited" }, 429);

        const { supabaseAdmin } = await import("@/lib/supabase/client.server");
        const { data: keyRow } = await supabaseAdmin
          .from("klout_tracking_keys")
          .select("site_id, secret_hash, revoked_at, sites:klout_sites!inner(id, workspace_id, currency)")
          .eq("public_key", body.key)
          .maybeSingle();

        if (!keyRow || keyRow.revoked_at || !keyRow.secret_hash) {
          return json({ error: "unknown key" }, 404);
        }
        const provided = await sha256Hex(secret);
        if (provided !== keyRow.secret_hash) return json({ error: "invalid secret" }, 401);

        const site = keyRow.sites as unknown as { id: string; workspace_id: string; currency: string };
        const currency = body.currency.toUpperCase();
        const occurredAt = body.occurredAt ?? new Date().toISOString();

        // Idempotency: (site, external order id) is unique.
        const { data: existing } = await supabaseAdmin
          .from("klout_purchases")
          .select("id")
          .eq("site_id", site.id)
          .eq("external_order_id", body.orderId)
          .maybeSingle();
        if (existing) return json({ ok: true, duplicate: true, purchaseId: existing.id });

        // Resolve visitor for attribution (anonymous id or known customer).
        let visitorId: string | null = null;
        if (body.anonId) {
          const { data: visitor } = await supabaseAdmin
            .from("klout_visitors")
            .select("id")
            .eq("site_id", site.id)
            .eq("anon_id", body.anonId)
            .maybeSingle();
          visitorId = visitor?.id ?? null;
        }

        let customerId: string | null = null;
        if (body.externalCustomerId) {
          const { data: customer } = await supabaseAdmin
            .from("klout_customers")
            .upsert(
              {
                site_id: site.id,
                external_id: body.externalCustomerId,
                visitor_id: visitorId,
                currency,
              },
              { onConflict: "site_id,external_id" },
            )
            .select("id, visitor_id, ltv_minor")
            .single();
          customerId = customer?.id ?? null;
          visitorId = visitorId ?? customer?.visitor_id ?? null;
          if (customer) {
            await supabaseAdmin
              .from("klout_customers")
              .update({ ltv_minor: Number(customer.ltv_minor) + body.amountMinor })
              .eq("id", customer.id);
          }
        }

        let attribution = {
          first_source: null as string | null,
          first_medium: null as string | null,
          first_campaign: null as string | null,
          last_source: null as string | null,
          last_medium: null as string | null,
          last_campaign: null as string | null,
          landing_path: null as string | null,
        };
        let sessionId: string | null = null;

        if (visitorId) {
          const { data: visitor } = await supabaseAdmin
            .from("klout_visitors")
            .select(
              "first_source, first_medium, first_campaign, last_source, last_medium, last_campaign, first_landing_path, last_landing_path",
            )
            .eq("id", visitorId)
            .maybeSingle();
          if (visitor) {
            const lastIsDirect = isDirectSource(visitor.last_source);
            attribution = {
              first_source: visitor.first_source,
              first_medium: visitor.first_medium,
              first_campaign: visitor.first_campaign,
              // last non-direct: never let a direct visit claim the sale
              last_source: lastIsDirect ? visitor.first_source : visitor.last_source,
              last_medium: lastIsDirect ? visitor.first_medium : visitor.last_medium,
              last_campaign: lastIsDirect ? visitor.first_campaign : visitor.last_campaign,
              landing_path: visitor.last_landing_path ?? visitor.first_landing_path,
            };
          }
          const { data: session } = await supabaseAdmin
            .from("klout_sessions")
            .select("id")
            .eq("visitor_id", visitorId)
            .order("started_at", { ascending: false })
            .limit(1)
            .maybeSingle();
          sessionId = session?.id ?? null;
        }

        const { data: purchase, error } = await supabaseAdmin
          .from("klout_purchases")
          .insert({
            site_id: site.id,
            customer_id: customerId,
            visitor_id: visitorId,
            session_id: sessionId,
            external_order_id: body.orderId,
            amount_minor: body.amountMinor,
            currency,
            occurred_at: occurredAt,
            ...attribution,
          })
          .select("id")
          .single();

        if (error) {
          if (error.message.includes("duplicate")) return json({ ok: true, duplicate: true });
          return json({ error: "purchase rejected" }, 500);
        }

        const { bumpUsage } = await import("@/lib/ingest.server");
        await bumpUsage(supabaseAdmin, site.workspace_id, 0, 1);

        return json({ ok: true, purchaseId: purchase.id });
      },
    },
  },
});
