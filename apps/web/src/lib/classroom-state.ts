import type { paths } from '@becomuna/sdk';
import { useEffect, useMemo } from 'react';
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
              signal,
              params: { path: { runId } },
            }),
          )
        : null,
  );
  const { loading, refetch } = query;
  const state = query.data?.state;
  useEffect(() => {
    if (!runId || !isClassroomId(runId) || loading || state === 'ended') return;
    const timer = window.setTimeout(() => void refetch(), 3000);
    return () => window.clearTimeout(timer);
  }, [runId, loading, refetch, state]);
  return query;
}
