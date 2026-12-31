import assert from 'node:assert/strict';
import test from 'node:test';
import {
  clearAllRecentDestinations,
  clearNamedRecentDestinations,
  readRecentDestinations,
  recentDestinationKey,
  recentDestinationLimit,
  recordRecentDestination,
  withRecentDestination,
  type RecentRecord,
} from '../src/lib/recent-destinations.js';

class MemoryStorage implements Storage {
  private values = new Map<string, string>();
  get length() {
    return this.values.size;
  }
  clear() {
    this.values.clear();
  }
  getItem(key: string) {
    return this.values.get(key) ?? null;
  }
  key(index: number) {
    return Array.from(this.values.keys())[index] ?? null;
  }
  removeItem(key: string) {
    this.values.delete(key);
  }
  setItem(key: string, value: string) {
    this.values.set(key, value);
  }
}

const scope = {
  accountId: 'account-a',
  organizationId: 'org-1',
  operationId: '',
};

const id = (number: number) =>
  `c2800000-0000-4000-8000-${String(number).padStart(12, '0')}`;
const entry: RecentRecord = { kind: 'class', id: id(1) };

void test('recents are newest first, one per record and bounded', () => {
  let list = withRecentDestination([], entry);
  list = withRecentDestination(list, { kind: 'event', id: id(2) });
  list = withRecentDestination(list, entry);
  assert.deepEqual(list, [entry, { kind: 'event', id: id(2) }]);
  for (let number = 0; number < 20; number += 1)
    list = withRecentDestination(list, { kind: 'event', id: id(number) });
  assert.equal(list.length, recentDestinationLimit);
});

void test('only the kind and id of a record are kept', () => {
  const storage = new MemoryStorage();
  recordRecentDestination(
    scope,
    { ...entry, title: 'Ada Lovelace' } as RecentRecord,
    storage,
  );
  assert.equal(
    storage.getItem(recentDestinationKey(scope)),
    JSON.stringify([entry]),
  );
  assert.deepEqual(
    withRecentDestination([], { kind: 'class', id: '../../admin' }),
    [],
  );
});

void test('each account and workspace has its own list', () => {
  const storage = new MemoryStorage();
  recordRecentDestination(scope, entry, storage);
  assert.equal(readRecentDestinations(storage, scope).length, 1);
  for (const other of [
    { ...scope, organizationId: 'org-2' },
    { ...scope, accountId: 'account-b' },
    { ...scope, accountId: '' },
  ])
    assert.deepEqual(readRecentDestinations(storage, other), []);
  storage.setItem(
    recentDestinationKey({ ...scope, organizationId: 'org-3' }),
    '{broken',
  );
  assert.deepEqual(
    readRecentDestinations(storage, { ...scope, organizationId: 'org-3' }),
    [],
  );
});

void test('ending a session forgets every list, and older lists that held names go at once', () => {
  const storage = new MemoryStorage();
  recordRecentDestination(scope, entry, storage);
  recordRecentDestination({ ...scope, accountId: 'account-b' }, entry, storage);
  storage.setItem('becomuna.recent.v1:account-a:-:-', '[{"label":"Ada"}]');
  storage.setItem('unrelated', 'kept');
  clearNamedRecentDestinations(storage);
  assert.equal(storage.length, 3);
  assert.equal(readRecentDestinations(storage, scope).length, 1);
  clearAllRecentDestinations(storage);
  assert.equal(storage.length, 1);
  assert.equal(storage.getItem('unrelated'), 'kept');
});
