import assert from 'node:assert/strict';
import test from 'node:test';
import {
  clearAccountRecentDestinations,
  clearAllRecentDestinations,
  readRecentDestinations,
  recentDestinationKey,
  recentDestinationLimit,
  recordRecentDestination,
  safeRecentPath,
  withRecentDestination,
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

void test('recents are newest first, unique by path and bounded', () => {
  let list = withRecentDestination(
    [],
    { path: '/classes/1', label: 'Digital Skills', kind: 'class' },
    new Date('2026-12-01T00:00:00Z'),
  );
  list = withRecentDestination(list, {
    path: '/calendar/events/2',
    label: 'Community orientation',
    kind: 'event',
  });
  list = withRecentDestination(list, {
    path: '/classes/1',
    label: 'Introduction to Digital Skills',
    kind: 'class',
  });
  assert.deepEqual(
    list.map((item) => [item.path, item.label]),
    [
      ['/classes/1', 'Introduction to Digital Skills'],
      ['/calendar/events/2', 'Community orientation'],
    ],
  );
  for (let index = 0; index < 20; index += 1)
    list = withRecentDestination(list, {
      path: `/calendar/events/${index}`,
      label: `Event ${index}`,
      kind: 'event',
    });
  assert.equal(list.length, recentDestinationLimit);
});

void test('only plain in-application paths are kept', () => {
  assert.equal(
    safeRecentPath('/organizations/1/people'),
    '/organizations/1/people',
  );
  assert.equal(safeRecentPath('https://evil.example/'), null);
  assert.equal(safeRecentPath('//evil.example/'), null);
  assert.equal(safeRecentPath('/register/1?token=secret'), null);
  assert.equal(safeRecentPath('/a#b'), null);
  assert.deepEqual(
    withRecentDestination([], {
      path: '//evil.example',
      label: 'Phish',
      kind: 'event',
    }),
    [],
  );
});

void test('lists are separated by account and workspace and ignore corrupt data', () => {
  const storage = new MemoryStorage();
  recordRecentDestination(
    scope,
    { path: '/classes/1', label: 'Class one', kind: 'class' },
    storage,
  );
  assert.equal(readRecentDestinations(storage, scope).length, 1);
  assert.equal(
    readRecentDestinations(storage, { ...scope, organizationId: 'org-2' })
      .length,
    0,
  );
  assert.equal(
    readRecentDestinations(storage, { ...scope, accountId: 'account-b' })
      .length,
    0,
  );
  assert.equal(
    readRecentDestinations(storage, { ...scope, accountId: '' }).length,
    0,
  );
  storage.setItem(
    recentDestinationKey({ ...scope, organizationId: 'org-3' }),
    '[{"path":"https://evil.example","label":"x","kind":"class","viewedAt":"x"}, 4',
  );
  assert.deepEqual(
    readRecentDestinations(storage, { ...scope, organizationId: 'org-3' }),
    [],
  );
});

void test('signing out removes every workspace list for that account only', () => {
  const storage = new MemoryStorage();
  const entry = {
    path: '/classes/1',
    label: 'Class one',
    kind: 'class',
  } as const;
  recordRecentDestination(scope, entry, storage);
  recordRecentDestination(
    { ...scope, organizationId: 'org-2' },
    entry,
    storage,
  );
  recordRecentDestination({ ...scope, accountId: 'account-b' }, entry, storage);
  storage.setItem('becomuna.appearance.v1:account-a', '{}');
  clearAccountRecentDestinations('account-a', storage);
  assert.equal(readRecentDestinations(storage, scope).length, 0);
  assert.equal(
    readRecentDestinations(storage, { ...scope, organizationId: 'org-2' })
      .length,
    0,
  );
  assert.equal(
    readRecentDestinations(storage, { ...scope, accountId: 'account-b' })
      .length,
    1,
  );
  assert.equal(storage.getItem('becomuna.appearance.v1:account-a'), '{}');
});

void test('any session ending on the device removes every account list and nothing else', () => {
  const storage = new MemoryStorage();
  const entry = {
    path: '/classes/1',
    label: 'Class one',
    kind: 'class',
  } as const;
  recordRecentDestination(scope, entry, storage);
  recordRecentDestination({ ...scope, accountId: 'account-b' }, entry, storage);
  storage.setItem('becomuna.appearance.v1:account-a', '{}');
  clearAllRecentDestinations(storage);
  assert.equal(readRecentDestinations(storage, scope).length, 0);
  assert.equal(
    readRecentDestinations(storage, { ...scope, accountId: 'account-b' })
      .length,
    0,
  );
  assert.equal(storage.getItem('becomuna.appearance.v1:account-a'), '{}');
});
