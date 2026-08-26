import { describe, expect, it } from "vitest";

import {
  CHARTABLE_METRICS,
  DASHBOARD_METRICS,
  GHOST_BAND_CEILING,
  GHOST_BAND_FLOOR,
  metricById,
  toGhostBand,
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
    expect(metricById("revenue").series?.(point)).toBe(20_000);
    expect(metricById("visitors").series?.(point)).toBe(400);
    expect(metricById("conversion").series?.(point)).toBeCloseTo(8 / 400, 10);
    expect(metricById("rpv").series?.(point)).toBe(50);
    expect(metricById("aov").series?.(point)).toBe(2_500);
  });

  it("yields zero rather than NaN or Infinity for an empty bucket", () => {
    for (const m of CHARTABLE_METRICS) {
      const value = m.series(empty);
      expect(Number.isFinite(value)).toBe(true);
      expect(value).toBe(0);
    }
  });

  it("declines to chart a metric it cannot honestly bucket", () => {
    // LTV needs unique paying customers per bucket; deriving it from orders
    // would silently replot order value under a second name.
    expect(metricById("ltv").series).toBeNull();
    expect(CHARTABLE_METRICS.map((m) => m.id)).not.toContain("ltv");
    expect(CHARTABLE_METRICS).toHaveLength(DASHBOARD_METRICS.length - 1);
  });

  it("never plots two metrics on an identical expression", () => {
    const shapes = CHARTABLE_METRICS.map((m) =>
      [point, empty, { ...point, visitors: 50, conversions: 1 }].map((p) => m.series(p)).join("|"),
    );
    expect(new Set(shapes).size).toBe(shapes.length);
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

describe("ghost banding", () => {
  const domain = 1000;

  it("maps a series into the band, lowest to floor and highest to ceiling", () => {
    const band = toGhostBand([10, 20, 30], domain);
    expect(band[0]).toBeCloseTo(GHOST_BAND_FLOOR * domain, 6);
    expect(band[2]).toBeCloseTo(GHOST_BAND_CEILING * domain, 6);
    expect(band[1]).toBeCloseTo(((GHOST_BAND_FLOOR + GHOST_BAND_CEILING) / 2) * domain, 6);
  });

  it("never escapes the band, so a ghost cannot overdraw the charted peaks", () => {
    for (const series of [
      [5, 900_000, 12],
      [0, 0, 1],
      [-40, 0, 40],
    ]) {
      for (const v of toGhostBand(series, domain)) {
        expect(v).toBeGreaterThanOrEqual(GHOST_BAND_FLOOR * domain - 1e-9);
        expect(v).toBeLessThanOrEqual(GHOST_BAND_CEILING * domain + 1e-9);
      }
    }
  });

  it("parks a flat series on the floor rather than dividing by zero", () => {
    const band = toGhostBand([7, 7, 7], domain);
    expect(band.every(Number.isFinite)).toBe(true);
    expect(band.every((v) => v === GHOST_BAND_FLOOR * domain)).toBe(true);
  });

  it("preserves shape independently of scale", () => {
    // Cents and a fraction describe the same rise; banding must agree.
    expect(toGhostBand([100, 300, 200], domain)).toEqual(toGhostBand([0.1, 0.3, 0.2], domain));
  });

  it("returns nothing for an empty series", () => {
    expect(toGhostBand([], domain)).toEqual([]);
  });
});
