import type { paths } from '@becomuna/sdk';
import { useEffect, useMemo, useRef } from 'react';
import { createApi, unwrap } from './api.js';
import { useApiContext } from './api-context.js';
import { isClassroomId } from './classroom-code.js';
import { useSdkQuery } from './query.js';
import { useSession } from './session.js';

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
    window.addEventListener('online', resume);
    document.addEventListener('visibilitychange', resume);
    return () => {
      if (timer !== undefined) window.clearTimeout(timer);
      window.removeEventListener('online', resume);
      document.removeEventListener('visibilitychange', resume);
    };
  }, [runId, loading, refetch, state, error]);
  return query;
}
