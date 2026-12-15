import { createBecomunaClient } from '@becomuna/sdk';
import { useEffect, useMemo, useRef, useState } from 'react';
import { webConfiguration } from './config.js';
import { isClassroomId } from './classroom-code.js';
import { unwrap } from './api.js';
import type { ClassroomState } from './classroom-state.js';

const connectionUnavailable = new Error('Classroom presentation unavailable.');

export function useClassroomPresentationState(
  runId: string | undefined,
  pairingToken: string | undefined,
) {
  const client = useMemo(
    () =>
      createBecomunaClient({
        baseUrl: webConfiguration.apiBaseUrl.replace(/\/$/, ''),
      }),
    [],
  );
  const [data, setData] = useState<ClassroomState | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<unknown>();
  const failures = useRef(0);

  async function refetch() {
    if (!runId || !isClassroomId(runId) || !pairingToken) {
      setData(null);
      return;
    }
    setLoading(true);
    try {
      const result = unwrap(
        await client.POST('/api/v1/class-runs/{runId}/presentation/read', {
          params: { path: { runId } },
          body: { pairingToken },
        }),
      );
      setData(result as ClassroomState);
      setError(undefined);
      failures.current = 0;
    } catch (caught) {
      setError(caught);
      setData(null);
      failures.current += 1;
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    failures.current = 0;
    void refetch();
  }, [runId, pairingToken]);

  useEffect(() => {
    if (!runId || !pairingToken || !navigator.onLine) return;
    if (data?.state === 'ended') return;
    let timer: number | undefined;
    function schedule() {
      if (timer !== undefined) window.clearTimeout(timer);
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
    schedule();
    const resume = () => {
      if (!document.hidden && navigator.onLine) void refetch();
      else schedule();
    };
    document.addEventListener('visibilitychange', resume);
    window.addEventListener('online', resume);
    return () => {
      if (timer !== undefined) window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', resume);
      window.removeEventListener('online', resume);
    };
  }, [runId, pairingToken, data?.state, error]);

  const networkAvailable = navigator.onLine;
  if (runId && pairingToken && !networkAvailable) {
    return {
      data: undefined,
      loading: false,
      error: connectionUnavailable,
      refetch,
    };
  }
  return { data: data ?? undefined, loading, error, refetch };
}