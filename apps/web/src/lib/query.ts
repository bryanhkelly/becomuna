import { useLayoutEffect, useMemo, useSyncExternalStore } from 'react';
import { learnAddressNames } from './address.js';
import { isTransientReadFailure } from './api-error.js';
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
  lastUpdatedAt?: string;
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

interface QueryOptions {
  /** Read-only views with explicit stale-content presentation may opt in. */
  retainOnTransientError?: boolean;
}

type QuerySnapshot<T> = QueryState<T> & { lastUpdatedAt?: string };

type Loader<T> = (signal: AbortSignal) => Promise<T>;

/** Shared only for the exact authenticated resource key and query epoch. */
class QueryResource<T> {
  private state: QuerySnapshot<T>;
  private listeners = new Map<
    () => void,
    { load: Loader<T>; retain: boolean }
  >();
  private controller: AbortController | undefined;
  private queue = createQueryRefreshQueue();
  private disposed = false;
  private queuedRefresh: number | undefined;

  constructor(
    private readonly key: string,
    private readonly epoch: number,
  ) {
    this.state = queryStateForKey(key);
  }

  snapshot = () => this.state;

  private publish(state: QuerySnapshot<T>) {
    if (this.disposed || !isQueryEpochCurrent(this.epoch)) return;
    this.state = state;
    for (const listener of this.listeners.keys()) listener();
  }

  subscribe(listener: () => void, load: Loader<T>, retain: boolean) {
    if (this.disposed) return () => undefined;
    this.listeners.set(listener, { load, retain });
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
    this.publish({ ...this.state, loading: true });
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
            lastUpdatedAt: new Date().toISOString(),
            error: undefined,
            loading: false,
          });
          this.queue.settle(generation);
        },
        (cause: unknown) => {
          if (!current()) return;
          this.controller = undefined;
          const error = cause ?? new Error('The resource could not be loaded.');
          const retained =
            this.state.lastUpdatedAt &&
            isTransientReadFailure(error) &&
            [...this.listeners.values()].some((entry) => entry.retain)
              ? this.state
              : undefined;
          this.publish({
            key: this.key,
            data: retained?.data,
            ...(retained?.lastUpdatedAt
              ? { lastUpdatedAt: retained.lastUpdatedAt }
              : {}),
            error,
            loading: false,
          });
          this.queue.settle(generation, { error });
        },
      );
  }

  refetch = (): Promise<void> => {
    const load = this.listeners.values().next().value?.load;
    if (!load || this.disposed || !isQueryEpochCurrent(this.epoch))
      return Promise.resolve();
    const { id, done } = this.queue.request();
    // Several accepted commands or subscribers may invalidate the same resource
    // in one turn. Cancel the superseded read immediately; start only one
    // read for the latest generation after all synchronous invalidations.
    this.controller?.abort();
    if (this.queuedRefresh === undefined) {
      queueMicrotask(() => {
        const generation = this.queuedRefresh;
        this.queuedRefresh = undefined;
        const latest = this.listeners.values().next().value?.load;
        if (
          generation !== undefined &&
          latest &&
          !this.disposed &&
          isQueryEpochCurrent(this.epoch)
        )
          this.start(latest, generation);
      });
    }
    this.queuedRefresh = id;
    return done;
  };

  setData = (data: T | undefined) => {
    // A command receipt (or explicit invalidation) supersedes reads started
    // before it. Settle their waiters and discard any in-flight response.
    this.controller?.abort();
    this.controller = undefined;
    this.queuedRefresh = undefined;
    this.queue.cancel();
    this.publish({
      key: this.key,
      data,
      ...(data !== undefined
        ? { lastUpdatedAt: new Date().toISOString() }
        : {}),
      error: undefined,
      loading: false,
    });
  };

  dispose() {
    this.disposed = true;
    this.queuedRefresh = undefined;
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

/** Stable, collision-free identities shared by all pages of an owned resource. */
export function scopedResourceKey(
  scope: string,
  name: string,
  args: readonly (string | number | boolean | null)[] = [],
): string {
  return JSON.stringify(['sdk-resource', scope, name, ...args]);
}

/** Refresh only mounted variants (including different filters/pages) in this scope. */
export async function invalidateSdkResource(
  scope: string,
  name: string,
  argsPrefix: readonly (string | number | boolean | null)[] = [],
): Promise<void> {
  const base = `${cacheEpoch}:${scopedResourceKey(scope, name, argsPrefix)}`;
  const variants = `${base.slice(0, -1)},`;
  await Promise.all(
    [...resources.entries()]
      .filter(
        ([key]) =>
          !key.endsWith(':disabled') &&
          (key === base || key.startsWith(variants)),
      )
      .map(([, resource]) => resource.refetch()),
  );
}

/** Refresh every mounted list of this name, whichever scope or filter it has. */
export async function refreshSdkResources(name: string): Promise<void> {
  const prefix = `${cacheEpoch}:`;
  await Promise.allSettled(
    [...resources.entries()]
      .filter(([key]) => {
        const own = key.slice(prefix.length);
        if (!key.startsWith(prefix) || !own.startsWith('["sdk-resource",'))
          return false;
        const [, , resource] = JSON.parse(
          own.slice(0, own.lastIndexOf(']') + 1),
        ) as unknown[];
        return resource === name;
      })
      .map(([, resource]) => resource.refetch()),
  );
}

/** A definition binds argument and result types to an owned resource name. */
export function defineSdkResource<
  TArgs extends readonly (string | number | boolean | null)[],
  TResult,
>(name: string) {
  const key = (scope: string, args: TArgs) =>
    scopedResourceKey(scope, name, args);
  return {
    key,
    invalidate: (scope: string, args: TArgs) =>
      invalidateSdkQuery(key(scope, args)),
    invalidateAll: (scope: string) => invalidateSdkResource(scope, name),
    use: (
      scope: string,
      args: TArgs,
      load: Loader<TResult>,
      options?: QueryOptions,
    ) => useSdkQuery<TResult>(key(scope, args), load, options),
  };
}

export function useSdkQuery<T>(
  key: string,
  load: Loader<T>,
  options: QueryOptions = {},
): QueryResult<T> {
  const epoch = useQueryEpoch();
  const fullKey = `${epoch}:${key}`;
  const retain = options.retainOnTransientError === true;
  const binding = useMemo(() => {
    const initial: QuerySnapshot<T> = queryStateForKey<T>(fullKey);
    const entry = {
      load,
      snapshot: () => existingResource<T>(fullKey)?.snapshot() ?? initial,
      subscribe: (listener: () => void) =>
        isQueryEpochCurrent(epoch)
          ? resourceFor<T>(fullKey, epoch).subscribe(
              listener,
              (signal) => entry.load(signal),
              retain,
            )
          : () => undefined,
      refetch: () => resources.get(fullKey)?.refetch() ?? Promise.resolve(),
      setData: (data: T | undefined) =>
        existingResource<T>(fullKey)?.setData(data),
    };
    // Loader updates are committed below without changing resource identity.
    return entry;
  }, [fullKey, epoch, retain]);
  useLayoutEffect(() => {
    binding.load = load;
  }, [binding, load]);
  const state = useSyncExternalStore(binding.subscribe, binding.snapshot);
  // Consumers that have not adopted retained-state presentation continue
  // to fail without data. There is no stale retention on permission denial.
  const hideRetained = state.error !== undefined && !retain;
  return {
    data: hideRetained ? undefined : state.data,
    error: state.error,
    loading: state.loading,
    ...(!hideRetained && state.lastUpdatedAt
      ? { lastUpdatedAt: state.lastUpdatedAt }
      : {}),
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
