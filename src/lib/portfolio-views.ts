/**
 * Saved Portfolio views: configuration only, never calculated analytics.
 *
 * Relative ranges ("Last 30 days") stay relative and are resolved at apply
 * time. Fixed ranges keep their exact dates forever.
 */
import type { AttributionModel } from "./metrics";
import { metricDef, type MetricId } from "./portfolio-metrics";

export type SortId =
  | "metric"
  | "growth"
  | "decline"
  | "current"
  | "name"
  | "health"
  | "recent_event"
  | "recently_added";

export const SORTS: { id: SortId; label: string }[] = [
  { id: "metric", label: "Top by metric" },
  { id: "growth", label: "Fastest growth" },
  { id: "decline", label: "Largest decline" },
  { id: "current", label: "Current value" },
  { id: "name", label: "Name" },
  { id: "health", label: "Tracker health" },
  { id: "recent_event", label: "Most recent event" },
  { id: "recently_added", label: "Recently added" },
];

export type ComparisonMode = "combined" | "compare" | "normalized";

export type ViewRange =
  | { kind: "relative"; days: number }
  | { kind: "fixed"; from: string; to: string };

export type ViewScope =
  | { kind: "all" }
  | { kind: "tags"; tagIds: string[] }
  | { kind: "sites"; siteIds: string[] };

export type PortfolioViewConfig = {
  scope: ViewScope;
  metric: MetricId;
  range: ViewRange;
  comparison: ComparisonMode;
  sort: SortId;
  /** Only meaningful for revenue metrics, but always stored. */
  model: AttributionModel;
};

export type SavedPortfolioView = {
  id: string;
  name: string;
  config: PortfolioViewConfig;
  updatedAt: string;
};

export const DEFAULT_VIEW_CONFIG: PortfolioViewConfig = {
  scope: { kind: "all" },
  metric: "visitors",
  range: { kind: "relative", days: 30 },
  comparison: "compare",
  sort: "metric",
  model: "last_non_direct",
};

const SORT_IDS = SORTS.map((s) => s.id);
const MODES: ComparisonMode[] = ["combined", "compare", "normalized"];
const MODELS: AttributionModel[] = ["first_touch", "last_non_direct"];

function isoDay(d: Date) {
  return d.toISOString().slice(0, 10);
}

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Defensive parse: a stored view must never crash the Portfolio. */
export function parseViewConfig(raw: unknown): PortfolioViewConfig {
  const c = (raw ?? {}) as Record<string, unknown>;
  const rawScope = (c["scope"] ?? {}) as Record<string, unknown>;
  let scope: ViewScope = DEFAULT_VIEW_CONFIG.scope;
  if (rawScope["kind"] === "tags" && Array.isArray(rawScope["tagIds"]))
    scope = { kind: "tags", tagIds: (rawScope["tagIds"] as unknown[]).map(String) };
  else if (rawScope["kind"] === "sites" && Array.isArray(rawScope["siteIds"]))
    scope = { kind: "sites", siteIds: (rawScope["siteIds"] as unknown[]).map(String) };

  const rawRange = (c["range"] ?? {}) as Record<string, unknown>;
  let range: ViewRange = DEFAULT_VIEW_CONFIG.range;
  if (
    rawRange["kind"] === "fixed" &&
    DAY_RE.test(String(rawRange["from"])) &&
    DAY_RE.test(String(rawRange["to"]))
  )
    range = { kind: "fixed", from: String(rawRange["from"]), to: String(rawRange["to"]) };
  else if (rawRange["kind"] === "relative" && Number(rawRange["days"]) > 0)
    range = { kind: "relative", days: Math.min(365, Math.round(Number(rawRange["days"]))) };

  const metric = metricDef(String(c["metric"]) as MetricId).id;
  const sort = SORT_IDS.includes(c["sort"] as SortId)
    ? (c["sort"] as SortId)
    : DEFAULT_VIEW_CONFIG.sort;
  const comparison = MODES.includes(c["comparison"] as ComparisonMode)
    ? (c["comparison"] as ComparisonMode)
    : DEFAULT_VIEW_CONFIG.comparison;
  const model = MODELS.includes(c["model"] as AttributionModel)
    ? (c["model"] as AttributionModel)
    : DEFAULT_VIEW_CONFIG.model;

  return { scope, metric, range, comparison, sort, model };
}

/** Relative definitions resolve against today; fixed ones are returned as-is. */
export function resolveRange(range: ViewRange): { from: string; to: string } {
  if (range.kind === "fixed") return { from: range.from, to: range.to };
  return {
    from: isoDay(new Date(Date.now() - (range.days - 1) * 86_400_000)),
    to: isoDay(new Date()),
  };
}

export function rangeLabel(range: ViewRange): string {
  if (range.kind === "fixed") return `${range.from} → ${range.to}`;
  if (range.days === 1) return "Today";
  return `Last ${range.days} days`;
}

export function scopeLabel(
  scope: ViewScope,
  lookup: { tags: { id: string; name: string }[] },
): string {
  if (scope.kind === "all") return "Entire portfolio";
  if (scope.kind === "sites")
    return `${scope.siteIds.length} website${scope.siteIds.length === 1 ? "" : "s"}`;
  const names = scope.tagIds
    .map((id) => lookup.tags.find((t) => t.id === id)?.name)
    .filter(Boolean);
  return names.length ? names.join(" + ") : "Tag group";
}

export function configEquals(a: PortfolioViewConfig, b: PortfolioViewConfig): boolean {
  return JSON.stringify(normalize(a)) === JSON.stringify(normalize(b));
}

function normalize(c: PortfolioViewConfig) {
  const scope =
    c.scope.kind === "tags"
      ? { kind: "tags", tagIds: [...c.scope.tagIds].sort() }
      : c.scope.kind === "sites"
        ? { kind: "sites", siteIds: [...c.scope.siteIds].sort() }
        : { kind: "all" };
  return { ...c, scope };
}
