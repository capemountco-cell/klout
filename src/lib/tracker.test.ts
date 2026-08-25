import { describe, expect, it } from "vitest";

import { classifyTracker, type HealthInput } from "./tracker.server";

const NOW = Date.parse("2026-01-15T12:00:00Z");

function input(partial: Partial<HealthInput> = {}): HealthInput {
  return {
    everReceived: false,
    lastEventAt: null,
    acceptedLast24h: 0,
    rejectedLast24h: 0,
    topRejection: null,
    diagnostic: null,
    now: NOW,
    ...partial,
  };
}

describe("classifyTracker", () => {
  it("reports a site that has never been reached as not installed", () => {
    expect(classifyTracker(input()).status).toBe("not_installed");
  });

  it("reports accepted traffic as connected", () => {
    expect(
      classifyTracker(
        input({
          everReceived: true,
          acceptedLast24h: 42,
          lastEventAt: new Date(NOW - 60_000).toISOString(),
        }),
      ).status,
    ).toBe("connected");
  });

  it("stays quiet for a healthy install with no recent traffic", () => {
    const verdict = classifyTracker(
      input({ everReceived: true, lastEventAt: new Date(NOW - 3 * 86_400_000).toISOString() }),
    );
    expect(verdict.status).toBe("quiet");
  });

  it("flags a site whose events are mostly rejected", () => {
    const verdict = classifyTracker(
      input({
        everReceived: true,
        acceptedLast24h: 1,
        rejectedLast24h: 90,
        topRejection: "domain_mismatch",
      }),
    );
    expect(verdict.status).toBe("needs_attention");
    expect(verdict.explanation).toContain("Domain mismatch");
  });

  it("does not call an install missing when only bots have reached it", () => {
    const verdict = classifyTracker(input({ botFilteredLast24h: 12 }));
    expect(verdict.status).toBe("quiet");
    expect(verdict.explanation).toContain("automated");
  });

  it("still reports not installed when the homepage has no snippet, bots or not", () => {
    const verdict = classifyTracker(
      input({
        botFilteredLast24h: 12,
        diagnostic: {
          lastCheckAt: new Date(NOW - 60_000).toISOString(),
          scriptFound: false,
          keyFound: false,
          errorCategory: "blocked",
        },
      }),
    );
    expect(verdict.status).toBe("not_installed");
  });

  it("never lets filtered bots alone push a site into needs attention", () => {
    // rejectedLast24h excludes bot_filtered rows upstream, so a bot-heavy site
    // with a little real traffic must still read as connected.
    const verdict = classifyTracker(
      input({
        everReceived: true,
        acceptedLast24h: 3,
        rejectedLast24h: 0,
        botFilteredLast24h: 400,
      }),
    );
    expect(verdict.status).toBe("connected");
  });
});
