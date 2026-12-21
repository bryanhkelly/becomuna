import assert from 'node:assert/strict';
import test from 'node:test';
import {
  storeCollectionView,
  storedCollectionView,
} from '../src/lib/collection-view-mode.js';

function memoryStorage(): Storage {
  const values = new Map<string, string>();
  return {
    get length() {
      return values.size;
    },
    clear: () => values.clear(),
    getItem: (key) => values.get(key) ?? null,
    key: (index) => [...values.keys()][index] ?? null,
    removeItem: (key) => void values.delete(key),
    setItem: (key, value) => void values.set(key, value),
  };
}

void test('a collection shows cards until the person chooses the list', () => {
  const store = memoryStorage();
  assert.equal(storedCollectionView('programs', store), 'cards');
  storeCollectionView('programs', 'list', store);
  assert.equal(storedCollectionView('programs', store), 'list');
  assert.equal(storedCollectionView('curriculum', store), 'cards');
});

void test('an unknown stored value or blocked storage falls back to cards', () => {
  const store = memoryStorage();
  store.setItem('becomuna.collection-view.discover', 'grid');
  assert.equal(storedCollectionView('discover', store), 'cards');
  const blocked = {
    ...memoryStorage(),
    getItem: () => {
      throw new Error('blocked');
    },
    setItem: () => {
      throw new Error('blocked');
    },
  } as Storage;
  assert.equal(storedCollectionView('discover', blocked), 'cards');
  assert.doesNotThrow(() => storeCollectionView('discover', 'list', blocked));
});
