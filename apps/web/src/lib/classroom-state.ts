import type { paths } from '@becomuna/sdk';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createApi, unwrap } from './api.js';
import { useApiContext } from './api-context.js';
import { isClassroomId } from './classroom-code.js';
import { useSdkQuery } from './query.js';
import { useSession } from './session.js';

const connectionUnavailable = new Error('Classroom connection unavailable.');

export type ClassroomState =
  paths['/api/v1/class-runs/{runId}/classroom']['get']['responses'][200]['content']['application/json'];

/** The server is authoritative; never infer connectivity from browser presence. */
export function useClassroomState(runId: string | undefined) {
  const { context } = useApiContext();
  const { headers, scopeKey } = useSession();
  const client = useMemo(() => createApi(context), [context]);
  const query = useSdkQuery(
    `${scopeKey}:classroom-state:${runId ?? ''}`,
    async (signal) =>
      runId && isClassroomId(runId)
        ? unwrap(
            await client.GET('/api/v1/class-runs/{runId}/classroom', {
              headers,
              signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
              params: { path: { runId } },
            }),
          )
        : null,
  );
  const { loading, refetch, error } = query;
  const networkConfirmed = useRef(navigator.onLine);
  const [networkAvailable, setNetworkAvailable] = useState(navigator.onLine);

  // Never continue projecting or enable classroom actions from an offline
  // snapshot. Reconnect must complete a fresh authorized server read first.
  useEffect(() => {
    let generation = 0;
    let active = true;
    function invalidate() {
      generation += 1;
      networkConfirmed.current = false;
      setNetworkAvailable(false);
    }
    function recover() {
      invalidate();
      const attempt = generation;
      void refetch().then(() => {
        if (active && attempt === generation && navigator.onLine) {
          networkConfirmed.current = true;
          setNetworkAvailable(true);
        }
      });
    }
    window.addEventListener('offline', invalidate);
    window.addEventListener('online', recover);
    if (!navigator.onLine) invalidate();
    else if (!networkConfirmed.current) recover();
    return () => {
      active = false;
      window.removeEventListener('offline', invalidate);
      window.removeEventListener('online', recover);
    };
  }, [refetch]);
  const state = query.data?.state;
  const failures = useRef(0);
  useEffect(() => {
    failures.current = 0;
  }, [runId, scopeKey]);
  useEffect(() => {
    if (
      !runId ||
      !isClassroomId(runId) ||
      loading ||
      state === 'ended' ||
      state === 'cancelled'
    ) {
      return;
    }
    failures.current = error ? failures.current + 1 : 0;
    let timer: number | undefined;
    function schedule() {
      if (timer !== undefined) window.clearTimeout(timer);
      if (!navigator.onLine) return;
      const delay = error
        ? Math.min(30000, 3000 * 2 ** Math.min(failures.current, 4))
        : document.hidden
          ? 15000
          : 3000;
      timer = window.setTimeout(
        () => void refetch(),
        delay + Math.floor(Math.random() * 500),
      );
    }
    function resume() {
      if (document.hidden || !navigator.onLine) {
        schedule();
      } else {
        if (timer !== undefined) window.clearTimeout(timer);
        void refetch();
      }
    }
    schedule();
    document.addEventListener('visibilitychange', resume);
    return () => {
      if (timer !== undefined) window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', resume);
    };
  }, [runId, loading, refetch, state, error]);
  if (runId && (!networkAvailable || !navigator.onLine)) {
    return { ...query, data: undefined, error: connectionUnavailable };
  }
  return query;
}
