/**
 * Portfolio performance states.
 *
 * Health is decided before performance: a site that never installed the
 * tracker, is still collecting, or went silent is never shown as "inactive",
 * because missing data is not the same as zero traffic.
 */
export type TrackerHealth = "not_installed" | "collecting" | "disconnected" | "healthy";

export type PerformanceState =
  | "tracker_issue"
  | "viral"
  | "surging"
  | "top"
  | "inactive"
  | "normal";

export type PortfolioMetric = "visitors" | "pageviews" | "revenue";

export const PORTFOLIO_METRICS: { id: PortfolioMetric; label: string }[] = [
  { id: "visitors", label: "Visitors" },
  { id: "pageviews", label: "Pageviews" },
  { id: "revenue", label: "Revenue" },
];

export type SiteStats = {
  siteId: string;
  visitors30: number;
  pageviews30: number;
  revenueMinor30: number;
  liveVisitors: number;
  expectedLive: number;
  events30: number;
  lastEventAt: string | null;
};

/** Tracker went quiet for this long -> treat as disconnected, not inactive. */
const SILENT_MS = 30 * 86_400_000;

/** Surge thresholds are relative to the site's own baseline, never absolute. */
const SURGE_MULTIPLIER = 2;
const SURGE_MIN_LIVE = 5;
const VIRAL_MULTIPLIER = 4;
const VIRAL_MIN_LIVE = 20;
/** Floor for the baseline so a quiet history cannot divide by zero. */
const BASELINE_FLOOR = 0.5;

export function trackerHealth(
  stats: Pick<SiteStats, "lastEventAt">,
  hasKey: boolean,
  now = Date.now(),
): TrackerHealth {
  if (!hasKey) return "not_installed";
  if (!stats.lastEventAt) return "collecting";
  if (now - new Date(stats.lastEventAt).getTime() > SILENT_MS) return "disconnected";
  return "healthy";
}

export function metricValue(stats: SiteStats, metric: PortfolioMetric): number {
  if (metric === "pageviews") return stats.pageviews30;
  if (metric === "revenue") return stats.revenueMinor30;
  return stats.visitors30;
}

export function surgeRatio(stats: Pick<SiteStats, "liveVisitors" | "expectedLive">): number {
  return stats.liveVisitors / Math.max(stats.expectedLive, BASELINE_FLOOR);
}

export function isViral(stats: Pick<SiteStats, "liveVisitors" | "expectedLive">): boolean {
  return stats.liveVisitors >= VIRAL_MIN_LIVE && surgeRatio(stats) >= VIRAL_MULTIPLIER;
}

export function isSurging(stats: Pick<SiteStats, "liveVisitors" | "expectedLive">): boolean {
  return stats.liveVisitors >= SURGE_MIN_LIVE && surgeRatio(stats) >= SURGE_MULTIPLIER;
}

/**
 * Rank across the whole portfolio (or the selected tag group), not just the
 * cards on screen. Rank 1 is best; sites with no value are unranked.
 */
export function rankPortfolio(
  stats: SiteStats[],
  metric: PortfolioMetric,
): Map<string, { rank: number; total: number; topDecile: boolean }> {
  const total = stats.length;
  const sorted = [...stats].sort((a, b) => metricValue(b, metric) - metricValue(a, metric));
  const cutoff = Math.max(1, Math.ceil(total * 0.1));
  const map = new Map<string, { rank: number; total: number; topDecile: boolean }>();
  sorted.forEach((s, i) => {
    const rank = i + 1;
    map.set(s.siteId, {
      rank,
      total,
      topDecile: total >= 2 && rank <= cutoff && metricValue(s, metric) > 0,
    });
  });
  return map;
}

export type SiteState = {
  state: PerformanceState;
  health: TrackerHealth;
  rank: number;
  total: number;
  /** Screen-reader friendly sentence describing the state. */
  statusText: string;
};

export function classifySite(input: {
  stats: SiteStats;
  hasKey: boolean;
  metric: PortfolioMetric;
  ranking: { rank: number; total: number; topDecile: boolean } | undefined;
  siteName: string;
  now?: number;
}): SiteState {
  const { stats, hasKey, ranking, siteName } = input;
  const health = trackerHealth(stats, hasKey, input.now);
  const rank = ranking?.rank ?? 0;
  const total = ranking?.total ?? 0;
  const rankText = rank > 0 ? ` Ranked ${rank} of ${total} by 30-day ${input.metric}.` : "";

  if (health !== "healthy") {
    const label =
      health === "not_installed"
        ? "tracker not installed"
        : health === "collecting"
          ? "still collecting first data"
          : "tracker disconnected — no events in 30 days";
    return {
      state: "tracker_issue",
      health,
      rank,
      total,
      statusText: `${siteName}: ${label}.`,
    };
  }

  if (isViral(stats)) {
    return {
      state: "viral",
      health,
      rank,
      total,
      statusText: `${siteName}: going viral, ${stats.liveVisitors} visitors live, about ${surgeRatio(stats).toFixed(1)} times the usual for this weekday and hour.${rankText}`,
    };
  }

  if (isSurging(stats)) {
    return {
      state: "surging",
      health,
      rank,
      total,
      statusText: `${siteName}: surging, ${stats.liveVisitors} visitors live, about ${surgeRatio(stats).toFixed(1)} times the usual for this weekday and hour.${rankText}`,
    };
  }

  if (ranking?.topDecile) {
    return {
      state: "top",
      health,
      rank,
      total,
      statusText: `${siteName}: top performer.${rankText}`,
    };
  }

  if (stats.visitors30 === 0) {
    return {
      state: "inactive",
      health,
      rank,
      total,
      statusText: `${siteName}: tracker healthy but no visitors in the last 30 days.`,
    };
  }

  return {
    state: "normal",
    health,
    rank,
    total,
    statusText: `${siteName}: normal activity.${rankText}`,
  };
}
