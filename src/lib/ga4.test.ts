import { describe, expect, it } from "vitest";

import {
  GoogleNotConnectedError,
  safeReturnPath,
  signState,
  verifyState,
  type GaReport,
  type GaReportRequest,
  type GaRunner,
} from "./ga4.server";
import {
  bucketKeys,
  bucketToIso,
  dailyPointsFromGa,
  dateRangeFor,
  enumerateDates,
  expectedLiveFromDaily,
  gaLive,
  gaPortfolio,
  gaRevenue,
  gaStats,
  mergeBreakdownRows,
  revenueDimensionName,
  totalsFromGa,
  ymdInZone,
  zonedToIso,
  type GaSite,
} from "./ga4-reports.server";

const row = (dims: string[], mets: number[]) => ({
  dimensionValues: dims.map((value) => ({ value })),
  metricValues: mets.map((v) => ({ value: String(v) })),
});

/** A runner that answers from a function of the request, recording calls. */
function fakeRunner(
  answer: (req: GaReportRequest, realtime: boolean) => GaReport,
): GaRunner & { calls: GaReportRequest[] } {
  const calls: GaReportRequest[] = [];
  return {
    calls,
    report: async (_p, req) => {
      calls.push(req);
      return answer(req, false);
    },
    realtime: async (_p, req) => {
      calls.push(req);
      return answer(req, true);
    },
  };
}

const site: GaSite = {
  siteId: "11111111-1111-4111-8111-111111111111",
  propertyId: "123456",
  timezone: "UTC",
  currency: "USD",
  createdAt: null,
};

describe("dates", () => {
  it("formats calendar dates in the property's time zone", () => {
    const instant = new Date("2026-12-18T03:00:00Z");
    expect(ymdInZone(instant, "UTC")).toBe("2026-12-18");
    expect(ymdInZone(instant, "America/Los_Angeles")).toBe("2026-12-17");
  });

  it("converts wall-clock time in a zone to the right instant", () => {
    expect(zonedToIso(2026, 12, 18, 0, "UTC")).toBe("2026-12-18T00:00:00.000Z");
    expect(zonedToIso(2026, 12, 18, 0, "America/New_York")).toBe("2026-12-18T05:00:00.000Z");
    expect(zonedToIso(2026, 7, 1, 9, "Europe/London")).toBe("2026-07-01T08:00:00.000Z");
  });

  it("never asks GA for future dates", () => {
    const now = new Date("2026-12-18T12:00:00Z");
    const r = dateRangeFor("2026-12-10T00:00:00Z", "2026-12-30T00:00:00Z", "UTC", now);
    expect(r).toEqual({ startDate: "2026-12-10", endDate: "2026-12-18" });
  });

  it("enumerates every bucket so gaps chart as zero", () => {
    expect(enumerateDates("2026-02-27", "2026-03-02")).toEqual([
      "2026-02-27",
      "2026-02-28",
      "2026-03-01",
      "2026-03-02",
    ]);
    const range = { startDate: "2026-12-01", endDate: "2026-12-02" };
    expect(bucketKeys(range, "day")).toEqual(["20261201", "20261202"]);
    expect(bucketKeys(range, "hour")).toHaveLength(48);
    expect(bucketKeys({ startDate: "2026-11-30", endDate: "2026-12-02" }, "month")).toEqual([
      "202611",
      "202612",
    ]);
    expect(bucketToIso("2026121809", "hour", "UTC")).toBe("2026-12-18T09:00:00.000Z");
  });
});

describe("oauth state", () => {
  const state = {
    w: "ws",
    u: "user",
    r: "/stats",
    d: "https://app/cb",
    e: Date.now() + 60_000,
    n: "x",
  };

  it("round-trips a signed state", async () => {
    const token = await signState(state, "secret");
    expect(await verifyState(token, "secret")).toEqual(state);
  });

  it("rejects a tampered or expired state", async () => {
    const token = await signState(state, "secret");
    expect(await verifyState(token, "other-secret")).toBeNull();
    const [body, sig] = token.split(".");
    expect(await verifyState(`${body}x.${sig}`, "secret")).toBeNull();
    const expired = await signState({ ...state, e: Date.now() - 1 }, "secret");
    expect(await verifyState(expired, "secret")).toBeNull();
  });

  it("only returns to same-app paths", () => {
    expect(safeReturnPath("/insights")).toBe("/insights");
    expect(safeReturnPath("https://evil.example")).toBe("/stats");
    expect(safeReturnPath("//evil.example")).toBe("/stats");
  });
});

describe("totals mapping", () => {
  it("derives bounces from engaged sessions and returning from new users", () => {
    const t = totalsFromGa(
      {
        totalUsers: 100,
        newUsers: 60,
        sessions: 150,
        engagedSessions: 90,
        screenPageViews: 450,
        averageSessionDuration: 75,
        keyEvents: 12,
      },
      4,
    );
    expect(t.visitors).toBe(100);
    expect(t.bouncedSessions).toBe(60);
    expect(t.returningVisitors).toBe(40);
    expect(t.pagesPerVisit).toBe(3);
    expect(t.goalCompletions).toBe(12);
    expect(t.activeSessions).toBe(4);
  });
});

describe("gaStats", () => {
  it("fills every card GA supports and leaves the rest empty", async () => {
    const run = fakeRunner((req, realtime) => {
      if (realtime) return { rows: [row([], [3])] };
      const dim = req.dimensions?.[0]?.name;
      if (!dim) return { rows: [row([], [100, 60, 150, 90, 450, 75, 12])] };
      if (dim === "date") return { rows: [row(["20261201"], [10, 12, 30])] };
      if (dim === "eventName") return { rows: [row(["purchase"], [5, 9])] };
      return { rows: [row([`${dim}-a`], [50, 70, 200, 0.4, 60])] };
    });
    const out = await gaStats(run, [site], {
      siteIds: [site.siteId],
      from: "2026-12-01T00:00:00Z",
      to: "2026-12-02T00:00:00Z",
      granularity: "day",
      excludeBounces: false,
      compare: "none",
    });
    expect(out.source).toBe("ga4");
    expect(out.totals.visitors).toBe(100);
    expect(out.totals.activeSessions).toBe(3);
    expect(out.comparison).toBeNull();
    expect(out.series.map((p) => p.visitors)).toEqual([10, 0]);
    expect(out.breakdowns.page[0]).toMatchObject({ key: "pagePath-a", pageviews: 200 });
    expect(out.breakdowns.goal_event[0]).toMatchObject({ key: "purchase", pageviews: 9 });
    expect(out.breakdowns.exit).toEqual([]);
    expect(out.breakdowns.error).toEqual([]);
    expect(out.notices).toEqual([]);
  });

  it("turns one failing report into a notice instead of a broken page", async () => {
    const run: GaRunner = {
      report: async (_p, req) => {
        if (req.dimensions?.[0]?.name === "browser") throw new Error("quota exhausted");
        return {};
      },
      realtime: async () => ({}),
    };
    const out = await gaStats(run, [site], {
      siteIds: [site.siteId],
      from: "2026-12-01T00:00:00Z",
      to: "2026-12-02T00:00:00Z",
      granularity: "day",
      excludeBounces: false,
      compare: "previous",
    });
    expect(out.notices).toHaveLength(1);
    expect(out.notices[0]!.message).toContain("quota exhausted");
  });

  it("lets a lost Google grant bubble up so the page can offer to reconnect", async () => {
    const run: GaRunner = {
      report: async () => {
        throw new GoogleNotConnectedError();
      },
      realtime: async () => ({}),
    };
    await expect(
      gaStats(run, [site], {
        siteIds: [site.siteId],
        from: "2026-12-01T00:00:00Z",
        to: "2026-12-02T00:00:00Z",
        granularity: "day",
        excludeBounces: false,
        compare: "none",
      }),
    ).rejects.toBeInstanceOf(GoogleNotConnectedError);
  });
});

describe("merging", () => {
  it("weights rates by sessions when combining rows", () => {
    const merged = mergeBreakdownRows([
      [{ key: "/", visitors: 10, sessions: 10, pageviews: 20, bounceRate: 1, avgDuration: 10 }],
      [{ key: "/", visitors: 30, sessions: 30, pageviews: 60, bounceRate: 0, avgDuration: 50 }],
    ]);
    expect(merged).toEqual([
      { key: "/", visitors: 40, sessions: 40, pageviews: 80, bounceRate: 0.25, avgDuration: 40 },
    ]);
  });
});

describe("gaRevenue", () => {
  it("maps purchases to the revenue summary in minor units", async () => {
    const run = fakeRunner((req) => {
      const dim = req.dimensions?.[0]?.name;
      if (!dim) return { rows: [row([], [200, 250, 900, 1234.5, 10, 8, 0.4, 90])] };
      if (dim === "date") return { rows: [row(["20261201"], [1234.5, 200, 10])] };
      return { rows: [row(["google"], [120, 150, 7, 900, 6])] };
    });
    const out = await gaRevenue(run, [site], {
      from: "2026-11-01T00:00:00Z",
      to: "2026-12-01T00:00:00Z",
      model: "last_non_direct",
    });
    expect(out.summary.revenueMinor).toBe(123450);
    expect(out.summary.purchases).toBe(10);
    expect(out.summary.payingCustomers).toBe(8);
    expect(out.summary.conversionRate).toBeCloseTo(0.04);
    expect(out.summary.aovMinor).toBeCloseTo(12345);
    expect(out.summary.bounceRate).toBeCloseTo(0.4);
    expect(out.sources[0]).toMatchObject({ key: "google", revenueMinor: 90000, purchases: 7 });
    expect(out.series.find((p) => p.revenueMinor > 0)).toMatchObject({ conversions: 10 });
  });

  it("switches GA dimensions with the attribution model", () => {
    expect(revenueDimensionName("sources", "first_touch")).toBe("firstUserSource");
    expect(revenueDimensionName("sources", "last_non_direct")).toBe("sessionSource");
    expect(revenueDimensionName("landings", "first_touch")).toBe("landingPage");
  });

  it("says why revenue is empty when GA has traffic but no purchases", async () => {
    const run = fakeRunner((req) =>
      req.dimensions ? {} : { rows: [row([], [200, 250, 900, 0, 0, 0, 0.4, 90])] },
    );
    const out = await gaRevenue(run, [site], {
      from: "2026-11-01T00:00:00Z",
      to: "2026-12-01T00:00:00Z",
      model: "first_touch",
    });
    expect(out.notices.some((n) => n.message.includes("purchase"))).toBe(true);
  });
});

describe("portfolio", () => {
  it("returns 60 zero-filled days aligned to the property's calendar", async () => {
    const run = fakeRunner((req, realtime) => {
      if (realtime) return { rows: [row([], [7, 20, 40])] };
      const end = req.dateRanges![0]!.endDate.replace(/-/g, "");
      return { rows: [row([end], [50, 60, 180, 40, 30, 99.99, 2, 2, 5])] };
    });
    const [out] = await gaPortfolio(run, [site], new Date("2026-12-18T12:00:00Z"));
    expect(out!.series).toHaveLength(60);
    expect(out!.series.at(-1)).toMatchObject({
      day: "2026-12-18",
      visitors: 50,
      bounced: 20,
      durationSeconds: 1800,
      revenueMinor: 9999,
    });
    expect(out!.liveVisitors).toBe(7);
    expect(out!.lastEventAt).toBe("2026-12-18T12:00:00.000Z");
  });

  it("estimates the expected live count from recent daily visitors", () => {
    const days = enumerateDates("2026-11-01", "2026-11-30");
    const series = dailyPointsFromGa(
      { rows: days.map((d) => row([d.replace(/-/g, "")], [96, 0, 0, 0, 0, 0, 0, 0, 0])) },
      days,
    );
    expect(expectedLiveFromDaily(series)).toBe(2);
  });
});

describe("live", () => {
  it("sums the last five minutes and builds a 30-minute series", async () => {
    const run = fakeRunner((req) => {
      const dim = req.dimensions?.[0]?.name;
      if (!dim) return { rows: [row([], [12, 80])] };
      if (dim === "minutesAgo" && req.metrics[0]?.name === "keyEvents") {
        return { rows: [row(["0"], [1]), row(["12"], [9])] };
      }
      if (dim === "minutesAgo") {
        return { rows: [row(["0"], [4, 10]), row(["3"], [2, 5]), row(["12"], [9, 9])] };
      }
      return { rows: [row([`${dim}-x`], [3])] };
    });
    const out = await gaLive(run, [site], Date.parse("2026-12-18T12:00:30Z"));
    expect(out.activeVisitors).toBe(12);
    expect(out.views5).toBe(6);
    expect(out.events5).toBe(15);
    expect(out.goals5).toBe(1);
    expect(out.series).toHaveLength(30);
    expect(out.series.at(-1)).toEqual({ bucket: "2026-12-18T12:00:00.000Z", views: 4 });
    expect(out.pages[0]).toEqual({ key: "unifiedScreenName-x", count: 3 });
    expect(out.windowMinutes).toBe(30);
  });

  it("keeps the views chart when key events aren't available in realtime", async () => {
    const run = fakeRunner((req) => {
      if (req.metrics[0]?.name === "keyEvents") throw new Error("Field keyEvents is not valid");
      if (req.dimensions?.[0]?.name === "minutesAgo") return { rows: [row(["0"], [4, 10])] };
      return {};
    });
    const out = await gaLive(run, [site], Date.parse("2026-12-18T12:00:30Z"));
    expect(out.views5).toBe(4);
    expect(out.goals5).toBe(0);
    expect(out.notices).toEqual([]);
  });
});
