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
  siteIds: string[];
  setSiteIds: (ids: string[]) => void;
  range: RangeId;
  setRange: (range: RangeId) => void;
  model: AttributionModel;
  setModel: (model: AttributionModel) => void;
  from: string;
  to: string;
  currency: string;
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
  const [model, setModelState] = useState<AttributionModel>("last_non_direct");
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    const stored = readStored();
    const valid = (stored.siteIds ?? []).filter((id) => allIds.includes(id));
    if (valid.length) setSiteIdsState(valid);
    if (stored.range) setRangeState(stored.range);
    if (stored.model) setModelState(stored.model);
    setHydrated(true);
  }, [allIds]);

  const persist = useCallback(
    (next: Partial<{ siteIds: string[]; range: RangeId; model: AttributionModel }>) => {
      if (typeof window === "undefined") return;
      window.localStorage.setItem(
        KEY,
        JSON.stringify({ siteIds, range, model, ...next }),
      );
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

  const setRange = useCallback(
    (next: RangeId) => {
      setRangeState(next);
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

  const days = RANGES.find((r) => r.id === range)?.days ?? 30;
  const value = useMemo<ScopeState>(() => {
    const to = new Date();
    const from = new Date(to.getTime() - days * 86_400_000);
    const activeSites = workspace.sites.filter((s) => siteIds.includes(s.id));
    return {
      workspace,
      siteIds: siteIds.length ? siteIds : allIds.slice(0, 1),
      setSiteIds,
      range,
      setRange,
      model,
      setModel,
      from: from.toISOString(),
      to: to.toISOString(),
      currency: activeSites[0]?.currency ?? "USD",
      activeSites,
    };
    // `hydrated` intentionally participates so queries refetch after restore.
  }, [workspace, siteIds, allIds, range, model, days, setSiteIds, setRange, setModel, hydrated]);

  return <ScopeContext.Provider value={value}>{children}</ScopeContext.Provider>;
}

export function useScope(): ScopeState {
  const ctx = useContext(ScopeContext);
  if (!ctx) throw new Error("useScope must be used inside ScopeProvider");
  return ctx;
}

/** Stable query key for any scoped data fetch. */
export function scopeKey(scope: ScopeState) {
  return [scope.siteIds.join(","), scope.range, scope.model] as const;
}
