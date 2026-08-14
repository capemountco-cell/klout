/**
 * Pure metric utilities. No I/O, no React — safe to unit test.
 * Money is always integer minor units (cents). Currencies are never mixed
 * silently: helpers that aggregate money require a single currency.
 */

export type Money = { amountMinor: number; currency: string };

export class MixedCurrencyError extends Error {
  constructor(currencies: string[]) {
    super(`Cannot aggregate mixed currencies: ${currencies.join(", ")}`);
    this.name = "MixedCurrencyError";
  }
}

/** Sum money values, refusing to silently blend currencies. */
export function sumMoney(values: Money[]): Money | null {
  if (values.length === 0) return null;
  const currencies = Array.from(new Set(values.map((v) => v.currency)));
  if (currencies.length > 1) throw new MixedCurrencyError(currencies);
  return {
    currency: currencies[0]!,
    amountMinor: values.reduce((acc, v) => acc + v.amountMinor, 0),
  };
}

/** Revenue per visitor, in minor units. Zero visitors => 0. */
export function revenuePerVisitor(revenueMinor: number, visitors: number): number {
  if (visitors <= 0) return 0;
  return revenueMinor / visitors;
}

/** Visitor -> paying customer conversion rate as a 0..1 fraction. */
export function conversionRate(customers: number, visitors: number): number {
  if (visitors <= 0) return 0;
  return customers / visitors;
}

/** Average order value in minor units. */
export function averageOrderValue(revenueMinor: number, purchases: number): number {
  if (purchases <= 0) return 0;
  return revenueMinor / purchases;
}

/** Average lifetime value per paying customer, minor units. */
export function averageLtv(revenueMinor: number, customers: number): number {
  if (customers <= 0) return 0;
  return revenueMinor / customers;
}

/** Relative change vs a previous period. Returns null when undefined (0 base). */
export function deltaPct(current: number, previous: number): number | null {
  if (previous === 0) return current === 0 ? 0 : null;
  return (current - previous) / previous;
}

export function bounceRate(bouncedSessions: number, sessions: number): number {
  if (sessions <= 0) return 0;
  return bouncedSessions / sessions;
}

// ---------------------------------------------------------------- formatting

export function formatMoney(
  amountMinor: number,
  currency: string,
  opts: { compact?: boolean } = {},
): string {
  const value = amountMinor / 100;
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    notation: opts.compact && Math.abs(value) >= 10_000 ? "compact" : "standard",
    maximumFractionDigits: opts.compact && Math.abs(value) >= 10_000 ? 1 : value % 1 === 0 ? 0 : 2,
  }).format(value);
}

export function formatCount(value: number): string {
  if (Math.abs(value) >= 10_000) {
    return new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(
      value,
    );
  }
  return new Intl.NumberFormat("en-US").format(Math.round(value));
}

export function formatPct(fraction: number, digits = 1): string {
  return `${(fraction * 100).toFixed(digits)}%`;
}

export function formatDelta(delta: number | null): string {
  if (delta === null) return "—";
  const sign = delta > 0 ? "+" : "";
  return `${sign}${(delta * 100).toFixed(1)}%`;
}

export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const m = Math.floor(s / 60);
  return m > 0 ? `${m}m ${s % 60}s` : `${s}s`;
}

// ---------------------------------------------------------------- attribution

export type AttributionModel = "first_touch" | "last_non_direct";

export type Touch = {
  source: string | null;
  medium: string | null;
  campaign?: string | null;
  timestamp: number;
};

export const DEFAULT_LOOKBACK_DAYS = 30;

const DIRECT_SOURCES = new Set(["direct", "", "(direct)", "none"]);

export function isDirect(touch: Touch): boolean {
  return !touch.source || DIRECT_SOURCES.has(touch.source.toLowerCase());
}

/**
 * Resolve the attributed touch for a conversion.
 * - first_touch: earliest touch inside the lookback window.
 * - last_non_direct: most recent NON-direct touch inside the window; a direct
 *   visit never overwrites a known non-direct source. Falls back to the latest
 *   direct touch only when no non-direct touch exists.
 */
export function resolveAttribution(
  touches: Touch[],
  conversionAt: number,
  model: AttributionModel = "last_non_direct",
  lookbackDays: number = DEFAULT_LOOKBACK_DAYS,
): Touch | null {
  const windowStart = conversionAt - lookbackDays * 86_400_000;
  const inWindow = touches
    .filter((t) => t.timestamp <= conversionAt && t.timestamp >= windowStart)
    .sort((a, b) => a.timestamp - b.timestamp);
  if (inWindow.length === 0) return null;

  if (model === "first_touch") return inWindow[0]!;

  for (let i = inWindow.length - 1; i >= 0; i--) {
    const touch = inWindow[i]!;
    if (!isDirect(touch)) return touch;
  }
  return inWindow[inWindow.length - 1]!;
}

export const ATTRIBUTION_LABELS: Record<AttributionModel, string> = {
  first_touch: "First touch",
  last_non_direct: "Last non-direct touch",
};

export const ATTRIBUTION_EXPLAINERS: Record<AttributionModel, string> = {
  first_touch:
    "Revenue is credited to the very first source that introduced the visitor, within a 30-day lookback.",
  last_non_direct:
    "Revenue is credited to the most recent source that was not a direct visit, within a 30-day lookback. Direct visits never overwrite a known source.",
};

// ---------------------------------------------------------------- funnels

export const STEP_OPERATORS = ["equals", "contains", "starts_with", "regex"] as const;
export type StepOperator = (typeof STEP_OPERATORS)[number];

export const STEP_OPERATOR_LABELS: Record<StepOperator, string> = {
  equals: "is exactly",
  contains: "contains",
  starts_with: "starts with",
  regex: "matches regex",
};

export type StepKind = "path" | "event";

/** Shared matcher so the editor preview and the funnel engine can never drift. */
export function matchesValue(operator: StepOperator, value: string, candidate: string): boolean {
  if (!candidate) return false;
  switch (operator) {
    case "equals":
      return candidate === value;
    case "contains":
      return candidate.includes(value);
    case "starts_with":
      return candidate.startsWith(value);
    case "regex":
      try {
        return new RegExp(value).test(candidate);
      } catch {
        return false;
      }
  }
}

export function makeStepMatcher(
  kind: StepKind,
  operator: StepOperator,
  value: string,
): (path: string, event: string | null) => boolean {
  return (path, event) =>
    kind === "event"
      ? matchesValue(operator, value, event ?? "")
      : matchesValue(operator, value, path);
}

/** Returns null when valid, otherwise a human-readable problem. */
export function validateStep(
  operator: StepOperator,
  value: string,
): string | null {
  if (!value.trim()) return "Add a value to match.";
  if (operator === "regex") {
    try {
      new RegExp(value);
    } catch (error) {
      return `Invalid regular expression: ${(error as Error).message}`;
    }
  }
  return null;
}

export type FunnelStepInput = { position: number; label: string; matcher: (path: string, event: string | null) => boolean };


export type FunnelStepResult = {
  position: number;
  label: string;
  entered: number;
  stepConversion: number;
  overallConversion: number;
  dropOff: number;
};

export type VisitorTrail = { path: string; event: string | null; at: number }[];

/**
 * Ordered funnel: a visitor counts for step N only if they matched every prior
 * step, in order, at or after the time of the previous match.
 */
export function computeFunnel(
  steps: FunnelStepInput[],
  trails: VisitorTrail[],
): FunnelStepResult[] {
  const ordered = [...steps].sort((a, b) => a.position - b.position);
  const counts = new Array(ordered.length).fill(0) as number[];

  for (const trail of trails) {
    const sorted = [...trail].sort((a, b) => a.at - b.at);
    let cursor = 0;
    for (let s = 0; s < ordered.length; s++) {
      const step = ordered[s]!;
      let matchedAt = -1;
      for (let i = cursor; i < sorted.length; i++) {
        const hit = sorted[i]!;
        if (step.matcher(hit.path, hit.event)) {
          matchedAt = i;
          break;
        }
      }
      if (matchedAt === -1) break;
      counts[s] = (counts[s] ?? 0) + 1;
      cursor = matchedAt + 1;
    }
  }

  const top = counts[0] ?? 0;
  return ordered.map((step, i) => {
    const entered = counts[i] ?? 0;
    const prev = i === 0 ? entered : (counts[i - 1] ?? 0);
    return {
      position: step.position,
      label: step.label,
      entered,
      stepConversion: prev > 0 ? entered / prev : 0,
      overallConversion: top > 0 ? entered / top : 0,
      dropOff: prev > 0 ? (prev - entered) / prev : 0,
    };
  });
}

// ---------------------------------------------------------------- idempotency

/**
 * Purchase idempotency: (site, external order id) identifies a purchase.
 * Re-submitting the same order must never add revenue twice.
 */
export function purchaseIdempotencyKey(siteId: string, externalOrderId: string): string {
  return `${siteId}:${externalOrderId.trim()}`;
}

export function dedupePurchases<T extends { siteId: string; externalOrderId: string }>(
  purchases: T[],
): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const p of purchases) {
    const key = purchaseIdempotencyKey(p.siteId, p.externalOrderId);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(p);
  }
  return out;
}
