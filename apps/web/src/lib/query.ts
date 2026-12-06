import { useLayoutEffect, useMemo, useSyncExternalStore } from 'react';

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
const resources = new Map<string, QueryResource<unknown>>();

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
  for (const resource of resources.values()) resource.dispose();
  resources.clear();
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
  const pending = new Map<
    number,
    { resolve: () => void; reject: (error: unknown) => void }
  >();
  return {
    request() {
      const id = ++generation;
      const done = new Promise<void>((resolve, reject) =>
        pending.set(id, { resolve, reject }),
      );
      // UI retry handlers may intentionally ignore the result. Awaiting callers
      // still receive the rejection and can distinguish failed readback.
      void done.catch(() => undefined);
      return { id, done };
    },
    settle(id: number, failure?: { error: unknown }) {
      for (const [generationId, waiter] of pending) {
        if (generationId <= id) {
          pending.delete(generationId);
          if (failure) waiter.reject(failure.error);
          else waiter.resolve();
        }
      }
    },
    cancel() {
      for (const waiter of pending.values()) waiter.resolve();
      pending.clear();
    },
  };
}

type Loader<T> = (signal: AbortSignal) => Promise<T>;

/** Shared only for the exact authenticated resource key and query epoch. */
class QueryResource<T> {
  private state: QueryState<T>;
  private listeners = new Map<() => void, Loader<T>>();
  private controller: AbortController | undefined;
  private queue = createQueryRefreshQueue();
  private disposed = false;

  constructor(
    private readonly key: string,
    private readonly epoch: number,
  ) {
    this.state = queryStateForKey(key);
  }

  snapshot = () => this.state;

  private publish(state: QueryState<T>) {
    if (this.disposed || !isQueryEpochCurrent(this.epoch)) return;
    this.state = state;
    for (const listener of this.listeners.keys()) listener();
  }

  subscribe(listener: () => void, load: Loader<T>) {
    if (this.disposed) return () => undefined;
    this.listeners.set(listener, load);
    if (this.listeners.size === 1 && this.state.loading && !this.controller)
      this.start(load, 0);
    return () => {
      this.listeners.delete(listener);
      // StrictMode may immediately subscribe again to the same resource.
      queueMicrotask(() => {
        if (this.listeners.size !== 0) return;
        this.dispose();
        if (resources.get(this.key) === (this as unknown))
          resources.delete(this.key);
      });
    };
  }

  private start(load: Loader<T>, generation: number) {
    this.controller?.abort();
    const controller = new AbortController();
    this.controller = controller;
    const current = () =>
      !this.disposed &&
      this.controller === controller &&
      !controller.signal.aborted &&
      isQueryEpochCurrent(this.epoch);
    this.publish({ ...this.state, error: undefined, loading: true });
    void Promise.resolve()
      .then(() => load(controller.signal))
      .then(
        (data) => {
          if (!current()) return;
          this.controller = undefined;
          this.publish({
            key: this.key,
            data,
            error: undefined,
            loading: false,
          });
          this.queue.settle(generation);
        },
        (cause: unknown) => {
          if (!current()) return;
          this.controller = undefined;
          const error = cause ?? new Error('The resource could not be loaded.');
          this.publish({
            key: this.key,
            data: undefined,
            error,
            loading: false,
          });
          this.queue.settle(generation, { error });
        },
      );
  }

  refetch = (): Promise<void> => {
    const load = this.listeners.values().next().value;
    if (!load || this.disposed || !isQueryEpochCurrent(this.epoch))
      return Promise.resolve();
    const { id, done } = this.queue.request();
    this.start(load, id);
    return done;
  };

  setData = (data: T | undefined) => {
    this.publish({ key: this.key, data, error: undefined, loading: false });
  };

  dispose() {
    this.disposed = true;
    this.controller?.abort();
    this.queue.cancel();
    this.listeners.clear();
  }
}

function resourceFor<T>(key: string, epoch: number): QueryResource<T> {
  const existing = resources.get(key);
  if (existing) return existing as unknown as QueryResource<T>;
  const resource = new QueryResource<T>(key, epoch);
  resources.set(key, resource as unknown as QueryResource<unknown>);
  return resource;
}

/** Refresh every mounted consumer of an exact scoped query key. */
export function invalidateSdkQuery(key: string): Promise<void> {
  return resources.get(`${cacheEpoch}:${key}`)?.refetch() ?? Promise.resolve();
}

/** A definition binds argument and result types to an owned resource name. */
export function defineSdkResource<
  TArgs extends readonly (string | number | boolean | null)[],
  TResult,
>(name: string) {
  return {
    key: (scope: string, args: TArgs) =>
      JSON.stringify(['sdk-resource', scope, name, ...args]),
    use: (scope: string, args: TArgs, load: Loader<TResult>) =>
      useSdkQuery<TResult>(
        JSON.stringify(['sdk-resource', scope, name, ...args]),
        load,
      ),
  };
}

export function useSdkQuery<T>(key: string, load: Loader<T>): QueryResult<T> {
  const epoch = useQueryEpoch();
  const fullKey = `${epoch}:${key}`;
  const binding = useMemo(() => {
    const initial = queryStateForKey<T>(fullKey);
    const entry = {
      load,
      snapshot: () =>
        (resources.get(fullKey) as QueryResource<T> | undefined)?.snapshot() ??
        initial,
      subscribe: (listener: () => void) =>
        isQueryEpochCurrent(epoch)
          ? resourceFor<T>(fullKey, epoch).subscribe(listener, (signal) =>
              entry.load(signal),
            )
          : () => undefined,
      refetch: () =>
        resources.get(fullKey)?.refetch() ?? Promise.resolve(),
      setData: (data: T | undefined) =>
        (resources.get(fullKey) as QueryResource<T> | undefined)?.setData(data),
    };
    return entry;
    // Loader updates are committed below; changing a closure does not change
    // the identity of the authenticated resource.
  }, [fullKey, epoch]);
  useLayoutEffect(() => {
    binding.load = load;
  }, [binding, load]);
  const state = useSyncExternalStore(binding.subscribe, binding.snapshot);
  return {
    data: state.data,
    error: state.error,
    loading: state.loading,
    refetch: binding.refetch,
    setData: binding.setData,
  };
}
