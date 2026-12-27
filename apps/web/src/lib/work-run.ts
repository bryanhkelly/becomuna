import { useSyncExternalStore } from 'react';

export interface WorkRunItem {
  id: string;
  /** What to do and for whom, such as `Decide: Mila Harbor`. */
  label: string;
  href: string;
}

/** The Work queue items being worked through, in the order shown there. */
export interface WorkRun {
  /** The session scope it was started in; another scope never shows it. */
  scope: string;
  items: readonly WorkRunItem[];
  position: number;
}

let current: WorkRun | undefined;
const listeners = new Set<() => void>();

/**
 * Kept in memory only, because the items name learners: a reload or another
 * workspace ends it, and the Work queue starts a new one.
 */
export function setWorkRun(run: WorkRun | undefined) {
  current = run;
  for (const listener of listeners) listener();
}

export function useWorkRun(): WorkRun | undefined {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => current,
    () => undefined,
  );
}

/**
 * Where the page being viewed is in the run: the item with exactly this
 * address, or the last one opened while its page is still showing.
 */
export function workRunPosition(
  run: WorkRun,
  location: { pathname: string; search: string },
): number | undefined {
  const address = location.pathname + location.search;
  if (run.items[run.position]?.href === address) return run.position;
  const exact = run.items.findIndex((item) => item.href === address);
  if (exact >= 0) return exact;
  const opened = run.items[run.position]?.href.split('?')[0];
  return opened === location.pathname ? run.position : undefined;
}
