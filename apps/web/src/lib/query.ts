import { useLayoutEffect, useMemo, useSyncExternalStore } from 'react';
import { learnAddressNames } from './address.js';
import {
  createQueryRefreshQueue,
  queryStateForKey,
  type QueryState,
} from '@becomuna/sdk';

export { createQueryRefreshQueue, queryStateForKey } from '@becomuna/sdk';

export interface QueryResult<T> {
  data: T | undefined;
  error: unknown;
  loading: boolean;
  refetch: () => Promise<void>;
  setData: (next: T | undefined) => void;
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
          learnAddressNames(data);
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

function existingResource<T>(key: string): QueryResource<T> | undefined {
  return resources.get(key) as unknown as QueryResource<T> | undefined;
}

function resourceFor<T>(key: string, epoch: number): QueryResource<T> {
  const existing = existingResource<T>(key);
  if (existing) return existing;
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
  const key = (scope: string, args: TArgs) =>
    JSON.stringify(['sdk-resource', scope, name, ...args]);
  return {
    key,
    use: (scope: string, args: TArgs, load: Loader<TResult>) =>
      useSdkQuery<TResult>(key(scope, args), load),
  };
}

export function useSdkQuery<T>(key: string, load: Loader<T>): QueryResult<T> {
  const epoch = useQueryEpoch();
  const fullKey = `${epoch}:${key}`;
  const binding = useMemo(() => {
    const initial = queryStateForKey<T>(fullKey);
    const entry = {
      load,
      snapshot: () => existingResource<T>(fullKey)?.snapshot() ?? initial,
      subscribe: (listener: () => void) =>
        isQueryEpochCurrent(epoch)
          ? resourceFor<T>(fullKey, epoch).subscribe(listener, (signal) =>
              entry.load(signal),
            )
          : () => undefined,
      refetch: () => resources.get(fullKey)?.refetch() ?? Promise.resolve(),
      setData: (data: T | undefined) =>
        existingResource<T>(fullKey)?.setData(data),
    };
    // Loader updates are committed below without changing resource identity.
    return entry;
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

/** Keep the authenticated query dormant until its view needs the result. */
export function useOptionalSdkQuery<T>(
  enabled: boolean,
  key: string,
  load: Loader<T>,
): QueryResult<T | undefined> {
  return useSdkQuery<T | undefined>(
    enabled ? key : `${key}:disabled`,
    enabled ? load : () => Promise.resolve(undefined),
  );
}
