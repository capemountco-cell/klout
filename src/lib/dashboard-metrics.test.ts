import { describe, expect, it } from "vitest";

import {
  DASHBOARD_METRICS,
  metricById,
  type MetricSummary,
  type TrendPoint,
} from "./dashboard-metrics";

const summary: MetricSummary = {
  currency: "USD",
  revenueMinor: 500_000,
  visitors: 1_000,
  purchases: 40,
  payingCustomers: 32,
  rpvMinor: 500,
  conversionRate: 0.032,
  aovMinor: 12_500,
  ltvMinor: 15_625,
};

const point: TrendPoint = {
  bucket: "2026-07-01T00:00:00Z",
  revenueMinor: 20_000,
  visitors: 400,
  conversions: 8,
};
const empty: TrendPoint = {
  bucket: "2026-07-02T00:00:00Z",
  revenueMinor: 0,
  visitors: 0,
  conversions: 0,
};

describe("dashboard metrics", () => {
  it("exposes six metrics with unique ids", () => {
    expect(DASHBOARD_METRICS).toHaveLength(6);
    expect(new Set(DASHBOARD_METRICS.map((m) => m.id)).size).toBe(6);
  });

  it("reads each metric's headline value off the summary", () => {
    expect(metricById("revenue").value(summary)).toBe(500_000);
    expect(metricById("visitors").value(summary)).toBe(1_000);
    expect(metricById("conversion").value(summary)).toBe(0.032);
    expect(metricById("rpv").value(summary)).toBe(500);
    expect(metricById("aov").value(summary)).toBe(12_500);
    expect(metricById("ltv").value(summary)).toBe(15_625);
  });

  it("derives per-bucket ratios from the three stored series", () => {
    expect(metricById("revenue").series(point)).toBe(20_000);
    expect(metricById("visitors").series(point)).toBe(400);
    expect(metricById("conversion").series(point)).toBeCloseTo(8 / 400, 10);
    expect(metricById("rpv").series(point)).toBe(50);
    expect(metricById("aov").series(point)).toBe(2_500);
  });

  it("yields zero rather than NaN or Infinity for an empty bucket", () => {
    for (const m of DASHBOARD_METRICS) {
      const value = m.series(empty);
      expect(Number.isFinite(value)).toBe(true);
      expect(value).toBe(0);
    }
  });

  it("only claims a delta for metrics the server actually compares", () => {
    // LTV has no period-over-period figure, so it must not borrow another's.
    expect(metricById("ltv").deltaKey).toBeNull();
    for (const m of DASHBOARD_METRICS) {
      if (m.deltaKey === null) continue;
      expect(["revenue", "visitors", "conversion", "rpv", "aov"]).toContain(m.deltaKey);
    }
  });

  it("hides the buyer hint when nobody has bought yet", () => {
    const ltv = metricById("ltv");
    expect(ltv.hint?.({ ...summary, payingCustomers: 0 })).toBeNull();
    expect(ltv.hint?.({ ...summary, payingCustomers: 1_102 })).toBe("1,102 buyers");
  });
});
