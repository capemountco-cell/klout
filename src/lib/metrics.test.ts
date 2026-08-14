import { describe, expect, it } from "vitest";

import {
  MixedCurrencyError,
  averageLtv,
  averageOrderValue,
  computeFunnel,
  conversionRate,
  dedupePurchases,
  purchaseIdempotencyKey,
  resolveAttribution,
  revenuePerVisitor,
  sumMoney,
  type Touch,
} from "./metrics";

describe("revenue per visitor", () => {
  it("divides minor units by unique visitors", () => {
    expect(revenuePerVisitor(120_000, 400)).toBe(300);
  });
  it("returns 0 with no visitors", () => {
    expect(revenuePerVisitor(120_000, 0)).toBe(0);
  });
});

describe("conversion rate", () => {
  it("is paying customers over visitors", () => {
    expect(conversionRate(25, 1000)).toBeCloseTo(0.025);
  });
  it("guards divide by zero", () => {
    expect(conversionRate(5, 0)).toBe(0);
  });
});

describe("aov + ltv", () => {
  it("computes AOV and LTV", () => {
    expect(averageOrderValue(10_000, 4)).toBe(2500);
    expect(averageLtv(10_000, 2)).toBe(5000);
  });
});

describe("currency safety", () => {
  it("sums a single currency", () => {
    expect(sumMoney([{ amountMinor: 100, currency: "USD" }, { amountMinor: 50, currency: "USD" }]))
      .toEqual({ amountMinor: 150, currency: "USD" });
  });
  it("refuses to blend currencies", () => {
    expect(() =>
      sumMoney([{ amountMinor: 100, currency: "USD" }, { amountMinor: 50, currency: "EUR" }]),
    ).toThrow(MixedCurrencyError);
  });
});

const day = 86_400_000;
const now = Date.UTC(2026, 0, 31);

const touches: Touch[] = [
  { source: "google", medium: "organic", timestamp: now - 20 * day },
  { source: "newsletter", medium: "email", timestamp: now - 5 * day },
  { source: "direct", medium: "none", timestamp: now - 1 * day },
];

describe("attribution", () => {
  it("first touch picks the earliest source in the window", () => {
    expect(resolveAttribution(touches, now, "first_touch")?.source).toBe("google");
  });

  it("last non-direct ignores a trailing direct visit", () => {
    expect(resolveAttribution(touches, now, "last_non_direct")?.source).toBe("newsletter");
  });

  it("falls back to direct when nothing else exists", () => {
    const onlyDirect: Touch[] = [{ source: "direct", medium: "none", timestamp: now - 2 * day }];
    expect(resolveAttribution(onlyDirect, now, "last_non_direct")?.source).toBe("direct");
  });

  it("respects the 30 day lookback", () => {
    const stale: Touch[] = [{ source: "google", medium: "organic", timestamp: now - 45 * day }];
    expect(resolveAttribution(stale, now, "first_touch")).toBeNull();
  });
});

describe("funnel ordering", () => {
  const steps = [
    { position: 1, label: "Landing", matcher: (p: string) => p === "/" },
    { position: 2, label: "Pricing", matcher: (p: string) => p === "/pricing" },
    { position: 3, label: "Signup", matcher: (p: string) => p === "/signup" },
  ];

  it("requires steps to happen in order", () => {
    const result = computeFunnel(steps, [
      [
        { path: "/", event: null, at: 1 },
        { path: "/pricing", event: null, at: 2 },
        { path: "/signup", event: null, at: 3 },
      ],
      // out of order: pricing before landing -> only step 1 counts
      [
        { path: "/pricing", event: null, at: 1 },
        { path: "/", event: null, at: 2 },
      ],
    ]);
    expect(result.map((r) => r.entered)).toEqual([2, 1, 1]);
    expect(result[1]!.stepConversion).toBeCloseTo(0.5);
    expect(result[1]!.dropOff).toBeCloseTo(0.5);
    expect(result[2]!.overallConversion).toBeCloseTo(0.5);
  });

  it("stops counting after the first missing step", () => {
    const result = computeFunnel(steps, [[{ path: "/", event: null, at: 1 }, { path: "/signup", event: null, at: 2 }]]);
    expect(result.map((r) => r.entered)).toEqual([1, 0, 0]);
  });
});

describe("purchase idempotency", () => {
  it("builds a stable key per site + order", () => {
    expect(purchaseIdempotencyKey("site-1", " ord_9 ")).toBe("site-1:ord_9");
  });

  it("drops duplicate orders and keeps distinct ones", () => {
    const rows = [
      { siteId: "a", externalOrderId: "ord_1", amountMinor: 100 },
      { siteId: "a", externalOrderId: "ord_1", amountMinor: 100 },
      { siteId: "b", externalOrderId: "ord_1", amountMinor: 100 },
    ];
    const deduped = dedupePurchases(rows);
    expect(deduped).toHaveLength(2);
    expect(deduped.reduce((n, r) => n + r.amountMinor, 0)).toBe(200);
  });
});
