import { useCallback, useEffect, useRef, useState } from 'react';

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

export function clearQueryCache(): void {
  cacheEpoch += 1;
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
  const [state, setState] = useState<QueryState<T>>(() =>
    queryStateForKey(key),
  );
  const [refresh, setRefresh] = useState(0);

  const refetch = useCallback(() => {
    setRefresh((value) => value + 1);
    return Promise.resolve();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    const startedEpoch = cacheEpoch;
    setState({
      key,
      data: undefined,
      error: undefined,
      loading: true,
    });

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
        setState({ key, data: next, error: undefined, loading: false });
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
          key,
          data: undefined,
          error: nextError,
          loading: false,
        });
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [key, refresh]);

  const visible = queryStateForKey(key, state);
  return {
    data: visible.data,
    error: visible.error,
    loading: visible.loading,
    refetch,
    setData: (next) => {
      setState({ key, data: next, error: undefined, loading: false });
    },
  };
}
