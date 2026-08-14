import { describe, expect, it } from "vitest";

import { emptyTotals, type Totals } from "./portfolio-metrics";
import { classifySite, rankPortfolio, trackerHealth, type SiteStats } from "./site-state";

const NOW = Date.parse("2026-01-15T12:00:00Z");

function totals(partial: Partial<Totals> = {}): Totals {
  return { ...emptyTotals(), visitors: 100, sessions: 120, pageviews: 400, ...partial };
}

function stats(partial: Partial<SiteStats> = {}): SiteStats {
  return {
    siteId: "a",
    current: totals(),
    previous: totals({ visitors: 80 }),
    liveVisitors: 0,
    expectedLive: 1,
    events30: 500,
    lastEventAt: new Date(NOW - 60_000).toISOString(),
    ...partial,
  };
}

describe("trackerHealth", () => {
  it("separates missing, collecting and silent trackers from real zeros", () => {
    expect(trackerHealth(stats(), false, NOW)).toBe("not_installed");
    expect(trackerHealth(stats({ lastEventAt: null }), true, NOW)).toBe("collecting");
    expect(
      trackerHealth(
        stats({ lastEventAt: new Date(NOW - 40 * 86_400_000).toISOString() }),
        true,
        NOW,
      ),
    ).toBe("disconnected");
    expect(trackerHealth(stats(), true, NOW)).toBe("healthy");
  });
});

describe("classifySite", () => {
  const base = { hasKey: true, metric: "visitors" as const, siteName: "Shop", now: NOW };

  it("marks a healthy site with no visitors inactive", () => {
    const s = classifySite({
      ...base,
      stats: stats({ current: totals({ visitors: 0 }) }),
      ranking: undefined,
    });
    expect(s.state).toBe("inactive");
  });

  it("never marks a disconnected tracker inactive", () => {
    const s = classifySite({
      ...base,
      stats: stats({
        current: totals({ visitors: 0 }),
        lastEventAt: new Date(NOW - 40 * 86_400_000).toISOString(),
      }),
      ranking: undefined,
    });
    expect(s.state).toBe("tracker_issue");
  });

  it("requires both the multiplier and the minimum live count to surge", () => {
    expect(
      classifySite({ ...base, stats: stats({ liveVisitors: 4 }), ranking: undefined }).state,
    ).toBe("normal");
    expect(
      classifySite({ ...base, stats: stats({ liveVisitors: 6 }), ranking: undefined }).state,
    ).toBe("surging");
    expect(
      classifySite({
        ...base,
        stats: stats({ liveVisitors: 24, expectedLive: 2 }),
        ranking: undefined,
      }).state,
    ).toBe("viral");
  });

  it("keeps the rank on a viral top performer", () => {
    const s = classifySite({
      ...base,
      stats: stats({ liveVisitors: 40, expectedLive: 2 }),
      ranking: { rank: 2, total: 50, topDecile: true },
    });
    expect(s.state).toBe("viral");
    expect(s.rank).toBe(2);
  });
});

describe("rankPortfolio", () => {
  it("ranks the whole group and flags the top decile", () => {
    const sites = Array.from({ length: 20 }, (_, i) =>
      stats({ siteId: `s${i}`, current: totals({ visitors: 100 - i }) }),
    );
    const ranked = rankPortfolio(sites, "visitors");
    expect(ranked.get("s0")?.rank).toBe(1);
    expect(ranked.get("s0")?.topDecile).toBe(true);
    expect(ranked.get("s1")?.topDecile).toBe(true);
    expect(ranked.get("s2")?.topDecile).toBe(false);
    expect(ranked.get("s19")?.total).toBe(20);
  });

  it("does not flag a zero-value site as a top performer", () => {
    const ranked = rankPortfolio(
      [
        stats({ siteId: "a", current: totals({ visitors: 0 }) }),
        stats({ siteId: "b", current: totals({ visitors: 0 }) }),
      ],
      "visitors",
    );
    expect(ranked.get("a")?.topDecile).toBe(false);
  });

  it("ranks bounce rate lowest-first", () => {
    const ranked = rankPortfolio(
      [
        stats({ siteId: "high", current: totals({ sessions: 100, bounced: 80 }) }),
        stats({ siteId: "low", current: totals({ sessions: 100, bounced: 10 }) }),
      ],
      "bounce",
    );
    expect(ranked.get("low")?.rank).toBe(1);
  });
});
