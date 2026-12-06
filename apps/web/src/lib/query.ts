import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';

export interface QueryResult<T> {
  data: T | undefined;
  error: unknown;
  loading: boolean;
  refetch: () => Promise<void>;
  setData: (next: T | undefined) => void;
}

interface QueryState<T> {
  key: string;
  data: T | undefined;
  error: unknown;
  loading: boolean;
}

let cacheEpoch = 0;
const cacheListeners = new Set<() => void>();

function subscribeToCache(listener: () => void): () => void {
  cacheListeners.add(listener);
  return () => {
    cacheListeners.delete(listener);
  };
}

function getCacheEpoch(): number {
  return cacheEpoch;
}

export function isQueryEpochCurrent(epoch: number): boolean {
  return epoch === cacheEpoch;
}

export function useQueryEpoch(): number {
  return useSyncExternalStore(subscribeToCache, getCacheEpoch);
}

export function clearQueryCache(): void {
  cacheEpoch += 1;
  for (const listener of cacheListeners) listener();
}

export function queryKey(scope: string, resource: string, detail = ''): string {
  return `${scope}:${resource}:${detail}`;
}

export function queryStateForKey<T>(
  key: string,
  current?: QueryState<T>,
): QueryState<T> {
  if (current?.key === key) return current;
  return { key, data: undefined, error: undefined, loading: true };
}

/** Wait for the requested refresh (or a newer one), including a failed read.
 * Cancellation settles callers without publishing results across scopes.
 */
export function createQueryRefreshQueue() {
  let generation = 0;
  const pending = new Map<number, () => void>();
  return {
    request() {
      const id = ++generation;
      const done = new Promise<void>((resolve) => pending.set(id, resolve));
      return { id, done };
    },
    settle(id: number) {
      for (const [generationId, resolve] of pending) {
        if (generationId <= id) {
          pending.delete(generationId);
          resolve();
        }
      }
    },
    cancel() {
      for (const resolve of pending.values()) resolve();
      pending.clear();
    },
  };
}

export function useSdkQuery<T>(
  key: string,
  load: (signal: AbortSignal) => Promise<T>,
): QueryResult<T> {
  const loader = useRef(load);
  loader.current = load;
  const epoch = useQueryEpoch();
  const stateKey = `${epoch}:${key}`;
  const [state, setState] = useState<QueryState<T>>(() =>
    queryStateForKey(stateKey),
  );
  const [refresh, setRefresh] = useState(0);
  const queue = useRef(createQueryRefreshQueue());
  const activeKey = useRef<string | undefined>(undefined);

  useEffect(() => {
    activeKey.current = stateKey;
    const currentQueue = queue.current;
    return () => {
      activeKey.current = undefined;
      currentQueue.cancel();
    };
  }, [stateKey]);

  const refetch = useCallback(() => {
    if (activeKey.current !== stateKey) return Promise.resolve();
    const { id, done } = queue.current.request();
    setRefresh(id);
    return done;
  }, [stateKey]);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    const startedEpoch = epoch;
    setState((current) => ({
      ...queryStateForKey(stateKey, current),
      error: undefined,
      loading: true,
    }));

    void loader
      .current(controller.signal)
      .then((next) => {
        if (
          !active ||
          controller.signal.aborted ||
          startedEpoch !== cacheEpoch
        ) {
          return;
        }
        setState({
          key: stateKey,
          data: next,
          error: undefined,
          loading: false,
        });
        queue.current.settle(refresh);
      })
      .catch((nextError: unknown) => {
        if (
          !active ||
          controller.signal.aborted ||
          startedEpoch !== cacheEpoch
        ) {
          return;
        }
        setState({
          key: stateKey,
          data: undefined,
          error: nextError,
          loading: false,
        });
        queue.current.settle(refresh);
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [stateKey, epoch, refresh]);

  const visible = queryStateForKey(stateKey, state);
  return {
    data: visible.data,
    error: visible.error,
    loading: visible.loading,
    refetch,
    setData: (next) => {
      setState({ key: stateKey, data: next, error: undefined, loading: false });
    },
  };
}
