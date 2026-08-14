/**
 * Portfolio performance states.
 *
 * Health is decided before performance: a site that never installed the
 * tracker, is still collecting, or went silent is never shown as "inactive",
 * because missing data is not the same as zero traffic.
 */
import { metricDef, metricValue, type MetricId, type Totals } from "./portfolio-metrics";

export type TrackerHealth = "not_installed" | "collecting" | "disconnected" | "healthy";

export type PerformanceState =
  | "tracker_issue"
  | "viral"
  | "surging"
  | "top"
  | "inactive"
  | "normal";

export type SiteStats = {
  siteId: string;
  /** Last 30 days. */
  current: Totals;
  /** The 30 days before that. */
  previous: Totals;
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

export function siteMetricValue(stats: SiteStats, metric: MetricId): number {
  return metricValue(stats.current, metric);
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

export type Ranking = { rank: number; total: number; topDecile: boolean };

/**
 * Rank across the whole portfolio (or the selected tag group), not just the
 * cards on screen. Rank 1 is best; sites with no value are never top-decile.
 */
export function rankPortfolio(stats: SiteStats[], metric: MetricId): Map<string, Ranking> {
  const lowerBetter = metric === "bounce";
  const total = stats.length;
  const value = (s: SiteStats) => siteMetricValue(s, metric);
  const sorted = [...stats].sort((a, b) =>
    lowerBetter ? value(a) - value(b) : value(b) - value(a),
  );
  const cutoff = Math.max(1, Math.ceil(total * 0.1));
  const map = new Map<string, Ranking>();
  sorted.forEach((s, i) => {
    const rank = i + 1;
    map.set(s.siteId, {
      rank,
      total,
      topDecile: total >= 2 && rank <= cutoff && (lowerBetter ? s.current.sessions > 0 : value(s) > 0),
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
  metric: MetricId;
  ranking: Ranking | undefined;
  siteName: string;
  now?: number;
}): SiteState {
  const { stats, hasKey, ranking, siteName } = input;
  const health = trackerHealth(stats, hasKey, input.now);
  const rank = ranking?.rank ?? 0;
  const total = ranking?.total ?? 0;
  const rankText =
    rank > 0 ? ` Ranked ${rank} of ${total} by 30-day ${metricDef(input.metric).short}.` : "";

  if (health !== "healthy") {
    const label =
      health === "not_installed"
        ? "tracker not installed"
        : health === "collecting"
          ? "still collecting first data"
          : "tracker disconnected — no events in 30 days";
    return { state: "tracker_issue", health, rank, total, statusText: `${siteName}: ${label}.` };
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
    return { state: "top", health, rank, total, statusText: `${siteName}: top performer.${rankText}` };
  }

  if (stats.current.visitors === 0) {
    return {
      state: "inactive",
      health,
      rank,
      total,
      statusText: `${siteName}: tracker healthy but no visitors in the last 30 days.`,
    };
  }

  return { state: "normal", health, rank, total, statusText: `${siteName}: normal activity.${rankText}` };
}
