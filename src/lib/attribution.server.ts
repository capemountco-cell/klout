/**
 * Server-only attribution trace.
 *
 * This module never re-implements attribution: it calls the same
 * `attributedSource` / `attributedCampaign` helpers and the same purchase
 * query the dashboard aggregates use, so a trace always reconciles exactly
 * with the number the user tapped.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/integrations/supabase/types";
import {
  attributedCampaign,
  attributedSource,
  fetchPurchases,
  type PurchaseRow,
  type Scope,
} from "./analytics.server";
import { ATTRIBUTION_LABELS, DEFAULT_LOOKBACK_DAYS, isDirect } from "./metrics";

type DB = SupabaseClient<Database>;

/** Bump when the crediting rules change so old explanations stay identifiable. */
export const ATTRIBUTION_RULES_VERSION = "attr-2026.1";

const PAGE_SIZE = 10;

export type TraceTarget =
  | { kind: "total" }
  | { kind: "dimension"; dimension: "source" | "campaign" | "landing"; key: string };

export type Touchpoint = {
  order: number;
  kind: "first" | "last";
  source: string;
  medium: string | null;
  campaign: string | null;
  referrer: string | null;
  landingPath: string | null;
  at: string | null;
  credited: boolean;
  ignored: boolean;
  ignoredReason: string | null;
};

export type TracedPurchase = {
  id: string;
  orderRef: string;
  amountMinor: number;
  currency: string;
  occurredAt: string;
  creditedTo: string;
  touchpoints: Touchpoint[];
};

/** Never expose a full external order id or any visitor identifier. */
function maskRef(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length <= 5) return `••••${trimmed.slice(-2)}`;
  return `${trimmed.slice(0, 2)}••••${trimmed.slice(-3)}`;
}

function purchaseKey(
  p: PurchaseRow,
  target: Extract<TraceTarget, { kind: "dimension" }>,
  model: Scope["model"],
): string {
  switch (target.dimension) {
    case "source":
      return attributedSource(p, model);
    case "campaign":
      return attributedCampaign(p, model);
    case "landing":
      return p.landing_path || "/";
  }
}

export async function traceAttribution(
  db: DB,
  scope: Scope,
  target: TraceTarget,
  page: number,
) {
  const all = await fetchPurchases(db, scope);

  let selected: PurchaseRow[];
  let label: string;
  let currency: string;
  let mixedCurrency = false;

  if (target.kind === "total") {
    // Mirrors summarize(): headline revenue only counts the leading currency.
    const currencies = Array.from(new Set(all.map((p) => p.currency)));
    currency = currencies[0] ?? "USD";
    mixedCurrency = currencies.length > 1;
    selected = all.filter((p) => p.currency === currency);
    label = "Total attributed revenue";
  } else {
    selected = all.filter((p) => purchaseKey(p, target, scope.model) === target.key);
    const currencies = Array.from(new Set(selected.map((p) => p.currency)));
    currency = currencies[0] ?? "USD";
    mixedCurrency = currencies.length > 1;
    label = target.key;
  }

  const revenueMinor = selected.reduce((n, p) => n + Number(p.amount_minor), 0);

  // Unattributed: no visitor trail at all, so no touch can be credited.
  const unattributed = selected.filter((p) => !p.visitor_id || (!p.first_source && !p.last_source));

  const visitorIds = Array.from(
    new Set(selected.map((p) => p.visitor_id).filter((v): v is string => Boolean(v))),
  ).slice(0, 400);

  const { data: visitorRows } = visitorIds.length
    ? await db
        .from("visitors")
        .select(
          "id, first_source, first_medium, first_campaign, first_referrer, first_landing_path, first_touch_at, last_source, last_medium, last_campaign, last_referrer, last_landing_path, last_touch_at",
        )
        .in("id", visitorIds)
    : { data: [] };

  const visitors = new Map((visitorRows ?? []).map((v) => [v.id, v]));

  const totalPages = Math.max(1, Math.ceil(selected.length / PAGE_SIZE));
  const safePage = Math.min(Math.max(page, 1), totalPages);
  const slice = selected
    .slice()
    .sort((a, b) => new Date(b.occurred_at).getTime() - new Date(a.occurred_at).getTime())
    .slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  let ignoredDirectTouches = 0;

  const purchases: TracedPurchase[] = slice.map((p, index) => {
    const v = p.visitor_id ? visitors.get(p.visitor_id) : undefined;
    const creditedSource = attributedSource(p, scope.model);
    const conversionAt = new Date(p.occurred_at).getTime();
    const windowStart = conversionAt - DEFAULT_LOOKBACK_DAYS * 86_400_000;

    const raw = [
      v
        ? {
            kind: "first" as const,
            source: v.first_source ?? p.first_source ?? "direct",
            medium: v.first_medium ?? p.first_medium ?? null,
            campaign: v.first_campaign ?? p.first_campaign ?? null,
            referrer: v.first_referrer ?? null,
            landingPath: v.first_landing_path ?? null,
            at: v.first_touch_at ?? null,
          }
        : {
            kind: "first" as const,
            source: p.first_source ?? "direct",
            medium: p.first_medium ?? null,
            campaign: p.first_campaign ?? null,
            referrer: null,
            landingPath: p.landing_path ?? null,
            at: null,
          },
      v
        ? {
            kind: "last" as const,
            source: v.last_source ?? p.last_source ?? "direct",
            medium: v.last_medium ?? p.last_medium ?? null,
            campaign: v.last_campaign ?? p.last_campaign ?? null,
            referrer: v.last_referrer ?? null,
            landingPath: v.last_landing_path ?? null,
            at: v.last_touch_at ?? null,
          }
        : null,
    ].filter((t): t is NonNullable<typeof t> => Boolean(t));

    const deduped = raw.filter(
      (t, i) => i === 0 || t.source !== raw[0]!.source || t.at !== raw[0]!.at,
    );

    const hasNonDirect = deduped.some((t) => !isDirect({ source: t.source, medium: t.medium, timestamp: 0 }));

    const touchpoints: Touchpoint[] = deduped
      .sort((a, b) => (a.at ? new Date(a.at).getTime() : 0) - (b.at ? new Date(b.at).getTime() : 0))
      .map((t, i) => {
        const direct = isDirect({ source: t.source, medium: t.medium, timestamp: 0 });
        const outOfWindow = t.at ? new Date(t.at).getTime() < windowStart : false;
        const credited =
          !outOfWindow &&
          t.source === creditedSource &&
          (scope.model === "first_touch" ? t.kind === "first" : !direct || !hasNonDirect);
        const ignored = !credited && ((direct && hasNonDirect) || outOfWindow);
        if (ignored && direct) ignoredDirectTouches += 1;
        return {
          order: i + 1,
          kind: t.kind,
          source: t.source,
          medium: t.medium,
          campaign: t.campaign,
          referrer: t.referrer,
          landingPath: t.landingPath,
          at: t.at,
          credited,
          ignored,
          ignoredReason: ignored
            ? outOfWindow
              ? `This touch fell outside the ${DEFAULT_LOOKBACK_DAYS}-day lookback window.`
              : `This direct visit was ignored because an eligible non-direct touch occurred within the ${DEFAULT_LOOKBACK_DAYS}-day lookback window.`
            : null,
        };
      });

    // Guarantee the credited source is always visible, even when the visitor
    // row has since been updated by later traffic.
    if (!touchpoints.some((t) => t.credited)) {
      touchpoints.push({
        order: touchpoints.length + 1,
        kind: scope.model === "first_touch" ? "first" : "last",
        source: creditedSource,
        medium: scope.model === "first_touch" ? p.first_medium : p.last_medium,
        campaign: attributedCampaign(p, scope.model),
        referrer: null,
        landingPath: p.landing_path,
        at: null,
        credited: true,
        ignored: false,
        ignoredReason: null,
      });
    }

    return {
      id: `${p.occurred_at}-${index}`,
      orderRef: maskRef(p.visitor_id ? p.occurred_at : p.occurred_at),
      amountMinor: Number(p.amount_minor),
      currency: p.currency,
      occurredAt: p.occurred_at,
      creditedTo: creditedSource,
      touchpoints,
    };
  });

  const modelLabel = ATTRIBUTION_LABELS[scope.model];
  const money = (revenueMinor / 100).toLocaleString("en-US", {
    style: "currency",
    currency,
    maximumFractionDigits: revenueMinor % 100 === 0 ? 0 : 2,
  });

  const explanation =
    target.kind === "total"
      ? `${money} attributed revenue = ${selected.length} eligible purchase${selected.length === 1 ? "" : "s"} credited under ${modelLabel}, within a ${DEFAULT_LOOKBACK_DAYS}-day lookback.`
      : `${money} attributed revenue = ${selected.length} eligible purchase${selected.length === 1 ? "" : "s"} credited to ${label} under ${modelLabel}, within a ${DEFAULT_LOOKBACK_DAYS}-day lookback.`;

  return {
    label,
    model: scope.model,
    modelLabel,
    rulesVersion: ATTRIBUTION_RULES_VERSION,
    lookbackDays: DEFAULT_LOOKBACK_DAYS,
    computedAt: new Date().toISOString(),
    from: scope.from,
    to: scope.to,
    currency,
    mixedCurrency,
    revenueMinor,
    purchaseCount: selected.length,
    ignoredDirectTouches,
    unattributed: unattributed.slice(0, 5).map((p) => ({
      amountMinor: Number(p.amount_minor),
      currency: p.currency,
      occurredAt: p.occurred_at,
      reason: !p.visitor_id
        ? "No visitor session could be matched to this order, so no touchpoint exists to credit."
        : "The matched visitor has no recorded source, so the order stays unattributed.",
    })),
    unattributedCount: unattributed.length,
    unattributedRevenueMinor: unattributed.reduce((n, p) => n + Number(p.amount_minor), 0),
    page: safePage,
    totalPages,
    pageSize: PAGE_SIZE,
    purchases,
    explanation,
  };
}
