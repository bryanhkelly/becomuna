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

export function useSdkQuery<T>(
  key: string,
  load: (signal: AbortSignal) => Promise<T>,
): QueryResult<T> {
  const loader = useRef(load);
  loader.current = load;
  const epoch = useSyncExternalStore(subscribeToCache, getCacheEpoch);
  const stateKey = `${epoch}:${key}`;
  const [state, setState] = useState<QueryState<T>>(() =>
    queryStateForKey(stateKey),
  );
  const [refresh, setRefresh] = useState(0);

  const refetch = useCallback(() => {
    setRefresh((value) => value + 1);
    return Promise.resolve();
  }, []);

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
