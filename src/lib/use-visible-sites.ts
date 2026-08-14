/**
 * Viewport-aware realtime scope for the Portfolio.
 *
 * Only cards currently on screen are refreshed, updates are coalesced before
 * they reach React, and polling pauses while the tab is in the background.
 * One batched request covers the whole visible set — never one per card.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

const COALESCE_MS = 300;

export function useVisibleSites() {
  const [visibleIds, setVisibleIds] = useState<string[]>([]);
  const [tabActive, setTabActive] = useState(true);
  const observerRef = useRef<IntersectionObserver | null>(null);
  const idsRef = useRef(new Set<string>());
  const elementIds = useRef(new WeakMap<Element, string>());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const flush = useCallback(() => {
    if (timer.current) return;
    timer.current = setTimeout(() => {
      timer.current = null;
      setVisibleIds((prev) => {
        const next = Array.from(idsRef.current).sort();
        if (prev.length === next.length && prev.every((id, i) => id === next[i])) return prev;
        return next;
      });
    }, COALESCE_MS);
  }, []);

  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const id = elementIds.current.get(entry.target);
          if (!id) continue;
          if (entry.isIntersecting) idsRef.current.add(id);
          else idsRef.current.delete(id);
        }
        flush();
      },
      { rootMargin: "200px 0px" },
    );
    observerRef.current = observer;
    return () => {
      observer.disconnect();
      observerRef.current = null;
      idsRef.current.clear();
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
    };
  }, [flush]);

  useEffect(() => {
    if (typeof document === "undefined") return;
    const onChange = () => setTabActive(document.visibilityState === "visible");
    onChange();
    document.addEventListener("visibilitychange", onChange);
    return () => document.removeEventListener("visibilitychange", onChange);
  }, []);

  /** Ref callback factory: attach to each card so it joins/leaves the set. */
  const register = useCallback(
    (id: string) => (el: HTMLElement | null) => {
      const observer = observerRef.current;
      if (!observer) return;
      if (el) {
        elementIds.current.set(el, id);
        observer.observe(el);
      } else {
        idsRef.current.delete(id);
        flush();
      }
    },
    [flush],
  );

  /** Drop ids that no longer exist after a filter/view change. */
  const prune = useCallback(
    (allowed: readonly string[]) => {
      const allow = new Set(allowed);
      let changed = false;
      for (const id of Array.from(idsRef.current))
        if (!allow.has(id)) {
          idsRef.current.delete(id);
          changed = true;
        }
      if (changed) flush();
    },
    [flush],
  );

  return useMemo(
    () => ({ visibleIds, tabActive, register, prune }),
    [visibleIds, tabActive, register, prune],
  );
}
