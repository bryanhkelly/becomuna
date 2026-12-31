import assert from 'node:assert/strict';
import test from 'node:test';
import {
  clearDeviceDrafts,
  deviceDraftKey,
  draftLifetimeMs,
  pruneDeviceDrafts,
  readDeviceDraft,
  removeDeviceDraft,
  writeDeviceDraft,
} from '../src/lib/device-draft-storage.js';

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
  personId: 'person-a',
  organizationId: 'org-1',
};
const keyOf = (change: Partial<typeof scope> = {}, record = 'class-1') => {
  const key = deviceDraftKey({ ...scope, ...change }, 'assignment', record);
  assert.ok(key);
  return key;
};
const values = { title: 'Essay', instructions: 'Write about tides.' };

void test('a draft comes back to the same person, workspace and record', () => {
  const storage = new MemoryStorage();
  writeDeviceDraft(keyOf(), 'saved', values, storage);
  assert.deepEqual(readDeviceDraft(keyOf(), 'saved', storage), values);
  for (const other of [
    keyOf({ accountId: 'account-b' }),
    keyOf({ personId: 'child' }),
    keyOf({ organizationId: 'org-2' }),
    keyOf({}, 'class-2'),
  ])
    assert.equal(readDeviceDraft(other, 'saved', storage), undefined);
  removeDeviceDraft(keyOf(), storage);
  assert.equal(storage.length, 0);
});

void test('nothing is kept without a signed-in person or a record', () => {
  assert.equal(
    deviceDraftKey({ ...scope, accountId: '' }, 'assignment', 'class-1'),
    undefined,
  );
  assert.equal(deviceDraftKey(scope, 'assignment', ''), undefined);
  assert.equal(
    readDeviceDraft(undefined, 'saved', new MemoryStorage()),
    undefined,
  );
});

void test('a draft of values that changed since is not put back over them', () => {
  const storage = new MemoryStorage();
  writeDeviceDraft(keyOf(), 'saved', values, storage);
  assert.equal(readDeviceDraft(keyOf(), 'saved again', storage), undefined);
  assert.ok(!storage.getItem(keyOf())?.includes('"saved"'));
});

void test('a draft ends after a day', () => {
  const storage = new MemoryStorage();
  writeDeviceDraft(keyOf(), 'saved', values, storage, 1_000);
  const last = 1_000 + draftLifetimeMs - 1;
  assert.deepEqual(readDeviceDraft(keyOf(), 'saved', storage, last), values);
  assert.equal(readDeviceDraft(keyOf(), 'saved', storage, last + 1), undefined);
  assert.equal(storage.length, 0);
});

void test('drafts go with the session, another account and their time', () => {
  const storage = new MemoryStorage();
  storage.setItem('unrelated', 'kept');
  writeDeviceDraft(keyOf(), '', values, storage);
  writeDeviceDraft(keyOf({ accountId: 'account-b' }), '', values, storage);
  writeDeviceDraft(keyOf({}, 'old'), '', values, storage, 0);
  pruneDeviceDrafts('account-a', storage);
  assert.deepEqual(readDeviceDraft(keyOf(), '', storage), values);
  assert.equal(storage.length, 2);
  clearDeviceDrafts(storage);
  assert.equal(storage.length, 1);
});

void test('a very long draft or a full device never breaks the form', () => {
  const storage = new MemoryStorage();
  writeDeviceDraft(keyOf(), '', { body: 'a'.repeat(70_000) }, storage);
  assert.equal(storage.length, 0);
  storage.setItem = () => {
    throw new Error('full');
  };
  writeDeviceDraft(keyOf(), '', values, storage);
  storage.getItem = () => '{broken';
  assert.equal(readDeviceDraft(keyOf(), '', storage), undefined);
});
