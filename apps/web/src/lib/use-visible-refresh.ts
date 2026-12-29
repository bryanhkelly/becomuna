import { useEffect } from 'react';

import { nextRefreshDelay } from './refresh-timing.js';

/** No hidden/offline churn, overlapping polling requests or unhandled refresh
 * rejections. Resume promptly after focus or reconnection; the query owns
 * errors and decides whether any previous data may be retained.
 */
export function useVisibleRefresh(
  active: boolean,
  refresh: () => Promise<void>,
  intervalMs: number,
  firstBoundary?: number,
  secondBoundary?: number,
) {
  useEffect(() => {
    if (!active) return undefined;
    let disposed = false;
    let pending = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    function clear() {
      if (timer !== undefined) clearTimeout(timer);
      timer = undefined;
    }
    function schedule() {
      clear();
      if (disposed || pending || document.hidden || !navigator.onLine) return;
      const boundaries = [firstBoundary, secondBoundary].filter(
        (time): time is number => time !== undefined,
      );
      timer = setTimeout(
        run,
        nextRefreshDelay(Date.now(), intervalMs, boundaries),
      );
    }
    function run() {
      clear();
      if (disposed || pending || document.hidden || !navigator.onLine) return;
      pending = true;
      void Promise.resolve()
        .then(refresh)
        .catch(() => undefined)
        .finally(() => {
          pending = false;
          schedule();
        });
    }
    schedule();
    document.addEventListener('visibilitychange', run);
    window.addEventListener('online', run);
    window.addEventListener('focus', run);
    return () => {
      disposed = true;
      clear();
      document.removeEventListener('visibilitychange', run);
      window.removeEventListener('online', run);
      window.removeEventListener('focus', run);
    };
  }, [active, refresh, intervalMs, firstBoundary, secondBoundary]);
}

/** Reread meeting status at the time boundary and periodically for host,
 * access, and membership changes. Never infer join eligibility in the browser.
 */
export function useMeetingStatusRefresh(
  active: boolean,
  query: { loading: boolean; refetch: () => Promise<void> },
  schedule:
    { startsAt?: string | null; endsAt?: string | null } | null | undefined,
  opensBeforeMs = 15 * 60_000,
) {
  useVisibleRefresh(
    active && !query.loading,
    query.refetch,
    10_000,
    schedule?.startsAt
      ? Date.parse(schedule.startsAt) - opensBeforeMs
      : undefined,
    schedule?.endsAt ? Date.parse(schedule.endsAt) : undefined,
  );
}
