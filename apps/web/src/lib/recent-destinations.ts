import { useEffect, useMemo, useSyncExternalStore } from 'react';

/**
 * A small, device-local list of in-application destinations the signed-in
 * account opened in one workspace. Only a path, a display label and a kind are
 * kept. Nothing here grants access: reopening a destination performs the
 * page's ordinary authorized reads, which may deny or no longer find it.
 */
export const recentDestinationKinds = [
  'class',
  'event',
  'organization',
  'administration',
  'deployment',
] as const;
export type RecentDestinationKind = (typeof recentDestinationKinds)[number];

export interface RecentDestination {
  path: string;
  label: string;
  kind: RecentDestinationKind;
  viewedAt: string;
}

export interface RecentDestinationScope {
  accountId: string;
  organizationId: string;
  operationId: string;
}

export const recentDestinationLimit = 8;
const keyPrefix = 'becomuna.recent.v1:';
const maxLabelLength = 120;

export function recentDestinationKey(scope: RecentDestinationScope): string {
  return `${keyPrefix}${scope.accountId}:${scope.organizationId || '-'}:${scope.operationId || '-'}`;
}

export const recentDestinationKindLabels: Record<
  RecentDestinationKind,
  string
> = {
  class: 'Class',
  event: 'Event',
  organization: 'Organization',
  administration: 'Administration',
  deployment: 'Site program',
};

/** Only same-application absolute paths without query strings or fragments. */
export function safeRecentPath(path: string): string | null {
  if (!path.startsWith('/') || path.startsWith('//')) return null;
  if (/[?#\\\s]/.test(path)) return null;
  return path;
}

function validEntry(value: unknown): value is RecentDestination {
  if (!value || typeof value !== 'object') return false;
  const entry = value as Record<string, unknown>;
  return (
    typeof entry['path'] === 'string' &&
    safeRecentPath(entry['path']) !== null &&
    typeof entry['label'] === 'string' &&
    entry['label'].length > 0 &&
    recentDestinationKinds.some((kind) => kind === entry['kind']) &&
    typeof entry['viewedAt'] === 'string'
  );
}

export function readRecentDestinations(
  storage: Pick<Storage, 'getItem'>,
  scope: RecentDestinationScope,
): RecentDestination[] {
  if (!scope.accountId) return [];
  try {
    const value: unknown = JSON.parse(
      storage.getItem(recentDestinationKey(scope)) ?? '[]',
    );
    return Array.isArray(value)
      ? value.filter(validEntry).slice(0, recentDestinationLimit)
      : [];
  } catch {
    return [];
  }
}

/** Most recent first, one entry per path, bounded. */
export function withRecentDestination(
  current: readonly RecentDestination[],
  entry: Omit<RecentDestination, 'viewedAt'>,
  now: Date = new Date(),
): RecentDestination[] {
  const path = safeRecentPath(entry.path);
  const label = Array.from(entry.label.trim())
    .slice(0, maxLabelLength)
    .join('');
  if (!path || !label) return [...current];
  return [
    { path, label, kind: entry.kind, viewedAt: now.toISOString() },
    ...current.filter((item) => item.path !== path),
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
  entry: Omit<RecentDestination, 'viewedAt'>,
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

/** Remove every workspace's list for one account, for example on sign-out. */
/** Forget every account's recent destinations on this device. Called whenever
 * a session ends here, however it ends, so the next person using a shared
 * device cannot read the previous person's record names from storage. */
export function clearAllRecentDestinations(
  storage: Storage | null = browserStorage(),
) {
  if (!storage) return;
  try {
    const keys: string[] = [];
    for (let index = 0; index < storage.length; index += 1) {
      const key = storage.key(index);
      if (key?.startsWith(keyPrefix)) keys.push(key);
    }
    for (const key of keys) storage.removeItem(key);
  } catch {
    return;
  }
}

export function clearAccountRecentDestinations(
  accountId: string,
  storage: Storage | null = browserStorage(),
) {
  if (!storage || !accountId) return;
  try {
    const prefix = `${keyPrefix}${accountId}:`;
    const keys: string[] = [];
    for (let index = 0; index < storage.length; index += 1) {
      const key = storage.key(index);
      if (key?.startsWith(prefix)) keys.push(key);
    }
    for (const key of keys) storage.removeItem(key);
  } catch {
    return;
  }
  publish();
}

export function useRecentDestinations(
  scope: RecentDestinationScope,
): RecentDestination[] {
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

/** Record a destination once its authorized read has produced a label. */
export function useRecordRecentDestination(
  scope: RecentDestinationScope,
  entry: Omit<RecentDestination, 'viewedAt'> | null,
) {
  const { accountId, organizationId, operationId } = scope;
  const path = entry?.path;
  const label = entry?.label;
  const kind = entry?.kind;
  useEffect(() => {
    if (!path || !label || !kind) return;
    recordRecentDestination(
      { accountId, organizationId, operationId },
      { path, label, kind },
    );
  }, [accountId, organizationId, operationId, path, label, kind]);
}
