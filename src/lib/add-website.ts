import { useSyncExternalStore } from "react";

/**
 * Tiny global store for the single, root-level Add Website sheet.
 * Keeps the sheet out of any other overlay's DOM subtree.
 */
let open = false;
const listeners = new Set<() => void>();

function emit() {
  for (const l of listeners) l();
}

export function openAddWebsite() {
  open = true;
  emit();
}

export function closeAddWebsite() {
  open = false;
  emit();
}

export function useAddWebsiteOpen() {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => open,
    () => false,
  );
}
