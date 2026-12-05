import { useEffect, useRef, useState } from 'react';

export interface QueryResult<T> {
  data: T | undefined;
  error: unknown;
  loading: boolean;
  refresh: () => void;
}

export function useApiQuery<T>(
  key: string,
  loader: (signal: AbortSignal) => Promise<T>,
): QueryResult<T> {
  const loaderRef = useRef(loader);
  loaderRef.current = loader;
  const [version, setVersion] = useState(0);
  const [state, setState] = useState<{
    data: T | undefined;
    error: unknown;
    loading: boolean;
  }>({ data: undefined, error: undefined, loading: true });

  useEffect(() => {
    const controller = new AbortController();
    setState((current) => ({ ...current, error: undefined, loading: true }));
    loaderRef
      .current(controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) {
          setState({ data, error: undefined, loading: false });
        }
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setState((current) => ({ ...current, error, loading: false }));
        }
      });
    return () => controller.abort();
  }, [key, version]);

  return {
    ...state,
    refresh: () => setVersion((current) => current + 1),
  };
}
