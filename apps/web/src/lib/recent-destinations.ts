import { useEffect, useMemo, useSyncExternalStore } from 'react';

/**
 * A small, device-local list of the records the signed-in account opened in
 * one workspace. Only what kind of record it was and its id are kept, never a
 * name. Names are read again each time from the API, which leaves out what the
 * person may no longer open, and opening one performs its page's own reads.
 */
export const recentRecordKinds = [
  'class',
  'event',
  'organization',
  'deployment',
  'program',
  'person',
] as const;

export interface RecentRecord {
  kind: (typeof recentRecordKinds)[number];
  id: string;
}

export interface RecentDestinationScope {
  accountId: string;
  organizationId: string;
  operationId: string;
}

export const recentDestinationLimit = 8;
const anyVersion = 'becomuna.recent.';
const keyPrefix = `${anyVersion}v2:`;

export function recentDestinationKey(scope: RecentDestinationScope): string {
  return `${keyPrefix}${scope.accountId}:${scope.organizationId || '-'}:${scope.operationId || '-'}`;
}

const uuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function validEntry(value: unknown): value is RecentRecord {
  if (!value || typeof value !== 'object') return false;
  const { kind, id } = value as Record<string, unknown>;
  return (
    recentRecordKinds.some((known) => known === kind) &&
    typeof id === 'string' &&
    uuid.test(id)
  );
}

export function readRecentDestinations(
  storage: Pick<Storage, 'getItem'>,
  scope: RecentDestinationScope,
): RecentRecord[] {
  if (!scope.accountId) return [];
  try {
    const value: unknown = JSON.parse(
      storage.getItem(recentDestinationKey(scope)) ?? '[]',
    );
    return Array.isArray(value)
      ? value
          .filter(validEntry)
          .map(({ kind, id }) => ({ kind, id }))
          .slice(0, recentDestinationLimit)
      : [];
  } catch {
    return [];
  }
}

/** Most recent first, one entry per record, bounded. */
export function withRecentDestination(
  current: readonly RecentRecord[],
  { kind, id }: RecentRecord,
): RecentRecord[] {
  if (!validEntry({ kind, id })) return [...current];
  return [
    { kind, id },
    ...current.filter((item) => item.kind !== kind || item.id !== id),
  ].slice(0, recentDestinationLimit);
}

const listeners = new Set<() => void>();
let version = 0;

function publish() {
  version += 1;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function browserStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function recordRecentDestination(
  scope: RecentDestinationScope,
  entry: RecentRecord,
  storage: Pick<Storage, 'getItem' | 'setItem'> | null = browserStorage(),
) {
  if (!storage || !scope.accountId) return;
  const next = withRecentDestination(
    readRecentDestinations(storage, scope),
    entry,
  );
  try {
    storage.setItem(recentDestinationKey(scope), JSON.stringify(next));
  } catch {
    // Storage may be full or unavailable; recents are a convenience only.
    return;
  }
  publish();
}

export function clearRecentDestinations(
  scope: RecentDestinationScope,
  storage: Pick<Storage, 'removeItem'> | null = browserStorage(),
) {
  if (!storage || !scope.accountId) return;
  try {
    storage.removeItem(recentDestinationKey(scope));
  } catch {
    return;
  }
  publish();
}

/** Forget every account's recent destinations on this device. Called whenever
 * a session ends here, however it ends, so the next person using a shared
 * device cannot read what the previous person opened. Lists written before
 * names were left out go too. */
export function clearAllRecentDestinations(
  storage: Storage | null = browserStorage(),
) {
  removeLists(storage, anyVersion);
}

/** Forget lists from before names were left out, which held names. */
export function clearNamedRecentDestinations(
  storage: Storage | null = browserStorage(),
) {
  removeLists(storage, `${anyVersion}v1:`);
}

function removeLists(storage: Storage | null, prefix: string) {
  if (!storage) return;
  try {
    const keys: string[] = [];
    for (let index = 0; index < storage.length; index += 1) {
      const key = storage.key(index);
      if (key?.startsWith(prefix)) keys.push(key);
    }
    for (const key of keys) storage.removeItem(key);
  } catch {
    return;
  }
}

export function useRecentDestinations(
  scope: RecentDestinationScope,
): RecentRecord[] {
  const current = useSyncExternalStore(
    subscribe,
    () => version,
    () => 0,
  );
  const { accountId, organizationId, operationId } = scope;
  return useMemo(() => {
    const storage = browserStorage();
    return storage && current >= 0
      ? readRecentDestinations(storage, {
          accountId,
          organizationId,
          operationId,
        })
      : [];
  }, [current, accountId, organizationId, operationId]);
}

/** Remember a record once its page has opened it for this person. */
export function useRecordRecentDestination(
  scope: RecentDestinationScope,
  entry: RecentRecord | undefined,
) {
  const { accountId, organizationId, operationId } = scope;
  const kind = entry?.kind;
  const id = entry?.id;
  useEffect(() => {
    if (!kind || !id) return;
    recordRecentDestination(
      { accountId, organizationId, operationId },
      { kind, id },
    );
  }, [accountId, organizationId, operationId, kind, id]);
}
