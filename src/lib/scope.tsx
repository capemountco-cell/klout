import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import { brand } from "./brand";
import type { AttributionModel } from "./metrics";
import type { WorkspaceBundle } from "./workspace.server";

export const RANGES = [
  { id: "24h", label: "24h", days: 1 },
  { id: "7d", label: "7 days", days: 7 },
  { id: "30d", label: "30 days", days: 30 },
  { id: "90d", label: "90 days", days: 90 },
] as const;

export type RangeId = (typeof RANGES)[number]["id"];

type ScopeState = {
  workspace: WorkspaceBundle;
  /** The single active website. Analytics always resolve against this. */
  siteId: string | null;
  setSiteId: (id: string) => void;
  siteIds: string[];
  setSiteIds: (ids: string[]) => void;
  range: RangeId;
  setRange: (range: RangeId) => void;
  /** 0 = current period, 1 = one period back, ... */
  periodOffset: number;
  shiftPeriod: (delta: number) => void;
  periodLabel: string;
  model: AttributionModel;
  setModel: (model: AttributionModel) => void;
  from: string;
  to: string;
  currency: string;
  activeSite: WorkspaceBundle["sites"][number] | null;
  activeSites: WorkspaceBundle["sites"];
};

const ScopeContext = createContext<ScopeState | null>(null);

const KEY = `${brand.storagePrefix}:scope`;

function readStored(): { siteIds?: string[]; range?: RangeId; model?: AttributionModel } {
  if (typeof window === "undefined") return {};
  try {
    return JSON.parse(window.localStorage.getItem(KEY) ?? "{}");
  } catch {
    return {};
  }
}

export function ScopeProvider({
  workspace,
  children,
}: {
  workspace: WorkspaceBundle;
  children: ReactNode;
}) {
  const allIds = useMemo(() => workspace.sites.map((s) => s.id), [workspace.sites]);
  const [siteIds, setSiteIdsState] = useState<string[]>(allIds.slice(0, 1));
  const [range, setRangeState] = useState<RangeId>("30d");
  const [periodOffset, setPeriodOffset] = useState(0);
  const [model, setModelState] = useState<AttributionModel>("last_non_direct");
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    const stored = readStored();
    // One site exists -> select it. Otherwise restore the last selection.
    const valid = (stored.siteIds ?? []).filter((id) => allIds.includes(id));
    if (valid.length) setSiteIdsState(valid);
    else setSiteIdsState(allIds.slice(0, 1));
    if (stored.range) setRangeState(stored.range);
    if (stored.model) setModelState(stored.model);
    setHydrated(true);
  }, [allIds]);

  const persist = useCallback(
    (next: Partial<{ siteIds: string[]; range: RangeId; model: AttributionModel }>) => {
      if (typeof window === "undefined") return;
      window.localStorage.setItem(KEY, JSON.stringify({ siteIds, range, model, ...next }));
    },
    [siteIds, range, model],
  );

  const setSiteIds = useCallback(
    (ids: string[]) => {
      const next = ids.length ? ids : allIds.slice(0, 1);
      setSiteIdsState(next);
      persist({ siteIds: next });
    },
    [allIds, persist],
  );

  const setSiteId = useCallback(
    (id: string) => {
      setSiteIdsState([id]);
      persist({ siteIds: [id] });
    },
    [persist],
  );

  const setRange = useCallback(
    (next: RangeId) => {
      setRangeState(next);
      setPeriodOffset(0);
      persist({ range: next });
    },
    [persist],
  );

  const setModel = useCallback(
    (next: AttributionModel) => {
      setModelState(next);
      persist({ model: next });
    },
    [persist],
  );

  const shiftPeriod = useCallback((delta: number) => {
    setPeriodOffset((prev) => Math.max(0, prev + delta));
  }, []);

  const days = RANGES.find((r) => r.id === range)?.days ?? 30;
  const value = useMemo<ScopeState>(() => {
    const spanMs = days * 86_400_000;
    const to = new Date(Date.now() - periodOffset * spanMs);
    const from = new Date(to.getTime() - spanMs);
    const effectiveIds = siteIds.length ? siteIds : allIds.slice(0, 1);
    const activeSites = workspace.sites.filter((s) => effectiveIds.includes(s.id));
    const rangeLabel = RANGES.find((r) => r.id === range)?.label ?? "30 days";
    return {
      workspace,
      siteId: effectiveIds[0] ?? null,
      setSiteId,
      siteIds: effectiveIds,
      setSiteIds,
      range,
      setRange,
      periodOffset,
      shiftPeriod,
      periodLabel:
        periodOffset === 0
          ? `Last ${rangeLabel}`
          : `${rangeLabel} ending ${to.toLocaleDateString()}`,
      model,
      setModel,
      from: from.toISOString(),
      to: to.toISOString(),
      currency: activeSites[0]?.currency ?? "USD",
      activeSite: activeSites[0] ?? null,
      activeSites,
    };
    // `hydrated` intentionally participates so queries refetch after restore.
  }, [
    workspace,
    siteIds,
    allIds,
    range,
    model,
    days,
    periodOffset,
    setSiteId,
    setSiteIds,
    setRange,
    setModel,
    shiftPeriod,
    hydrated,
  ]);

  return <ScopeContext.Provider value={value}>{children}</ScopeContext.Provider>;
}

export function useScope(): ScopeState {
  const ctx = useContext(ScopeContext);
  if (!ctx) throw new Error("useScope must be used inside ScopeProvider");
  return ctx;
}

/** Stable query key for any scoped data fetch. */
export function scopeKey(scope: ScopeState) {
  return [scope.siteIds.join(","), scope.range, scope.periodOffset, scope.model] as const;
}
