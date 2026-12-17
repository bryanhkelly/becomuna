import assert from 'node:assert/strict';
import test from 'node:test';
import { retainMarketplaceRequest } from '../src/lib/marketplace-request-recovery.js';

const first = '11111111-1111-4111-8111-111111111111';
const second = '22222222-2222-4222-8222-222222222222';

function storage() {
  const entries = new Map<string, string>();
  return {
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => void entries.set(key, value),
  };
}

void test('recover the original purchase key after remount or reload', () => {
  const store = storage();
  assert.equal(
    retainMarketplaceRequest(store, 'scope', 'price', () => first),
    first,
  );
  assert.equal(
    retainMarketplaceRequest(store, 'scope', 'price', () => second),
    first,
  );
  assert.equal(
    retainMarketplaceRequest(store, 'other', 'price', () => second),
    second,
  );
});

void test('changed terms and damaged recovery records cannot create new orders', () => {
  const store = storage();
  retainMarketplaceRequest(store, 'scope', 'price', () => first);
  assert.throws(() =>
    retainMarketplaceRequest(store, 'scope', 'changed', () => second),
  );
  store.setItem('scope', '{invalid');
  assert.throws(() =>
    retainMarketplaceRequest(store, 'scope', 'price', () => second),
  );
});

void test('storage failure prevents the caller from receiving a request key', () => {
  assert.throws(() =>
    retainMarketplaceRequest(
      {
        getItem: () => null,
        setItem: () => {
          throw new Error('Storage unavailable');
        },
      },
      'scope',
      'price',
      () => first,
    ),
  );
});
