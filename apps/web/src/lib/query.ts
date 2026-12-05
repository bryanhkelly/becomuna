import { useCallback, useEffect, useRef, useState } from 'react';

export interface QueryResult<T> {
  data: T | undefined;
  error: unknown;
  loading: boolean;
  refetch: () => Promise<void>;
  setData: (next: T | undefined) => void;
}

const cache = new Map<string, unknown>();
const generation = new Map<string, number>();

export function clearQueryCache(scope?: string): void {
  if (!scope) {
    cache.clear();
    generation.clear();
    return;
  }
  for (const key of cache.keys()) {
    if (key.startsWith(`${scope}:`)) cache.delete(key);
  }
  for (const key of generation.keys()) {
    if (key.startsWith(`${scope}:`)) generation.delete(key);
  }
}

export function queryKey(scope: string, resource: string, detail = ''): string {
  return `${scope}:${resource}:${detail}`;
}

export function useSdkQuery<T>(
  key: string,
  load: (signal: AbortSignal) => Promise<T>,
): QueryResult<T> {
  const loader = useRef(load);
  loader.current = load;
  const [data, setData] = useState<T | undefined>(
    () => cache.get(key) as T | undefined,
  );
  const [error, setError] = useState<unknown>();
  const [loading, setLoading] = useState(!cache.has(key));
  const [refresh, setRefresh] = useState(0);

  const refetch = useCallback(() => {
    setRefresh((value) => value + 1);
    return Promise.resolve();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    const startedGeneration = (generation.get(key) ?? 0) + 1;
    generation.set(key, startedGeneration);
    if (!cache.has(key)) setLoading(true);
    setError(undefined);

    void loader
      .current(controller.signal)
      .then((next) => {
        if (
          active &&
          startedGeneration === generation.get(key) &&
          !controller.signal.aborted
        ) {
          cache.set(key, next);
          setData(next);
          setLoading(false);
        }
      })
      .catch((nextError: unknown) => {
        if (active && !controller.signal.aborted) {
          setError(nextError);
          setLoading(false);
        }
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [key, refresh]);

  return {
    data,
    error,
    loading,
    refetch,
    setData: (next) => {
      if (next === undefined) cache.delete(key);
      else cache.set(key, next);
      setData(next);
    },
  };
}
