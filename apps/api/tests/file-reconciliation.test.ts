import assert from 'node:assert/strict';
import test from 'node:test';
import { reconcileAbandonedUploads } from '../src/modules/files/reconciliation.js';
import type { StoredObject } from '../src/modules/files/storage.js';

const object: StoredObject = {
  organizationId: '10000000-0000-4000-8000-000000000001',
  assetId: '20000000-0000-4000-8000-000000000001',
  contentType: 'application/pdf',
  size: 32,
  sha256: 'a'.repeat(64),
};
const clock = () => new Date('2026-12-04T00:00:00Z');

void test('cleanup confirms only after storage confirms absence', async () => {
  const calls: string[] = [];
  const result = await reconcileAbandonedUploads(
    {
      claim: (claimId) =>
        Promise.resolve([
          {
            object,
            claimId,
            claimExpiresAt: new Date(clock().getTime() + 900_000),
          },
        ]),
      confirm: (id) => {
        assert.equal(id, object.assetId);
        calls.push('confirm');
        return Promise.resolve(true);
      },
    },
    {
      deleteAbandonedObject: (input) => {
        assert.deepEqual(input, object);
        calls.push('delete');
        return Promise.resolve();
      },
    },
    1,
    clock,
  );
  assert.deepEqual(calls, ['delete', 'confirm']);
  assert.deepEqual(result, { claimed: 1, confirmed: 1, deferred: 0 });
});

void test('failed deletion or expired lease never confirms cleanup', async () => {
  let deletes = 0;
  let confirms = 0;
  const result = await reconcileAbandonedUploads(
    {
      claim: (claimId) =>
        Promise.resolve([
          {
            object,
            claimId,
            claimExpiresAt: new Date(clock().getTime() + 900_000),
          },
          {
            object,
            claimId,
            claimExpiresAt: new Date(clock().getTime() + 10_000),
          },
        ]),
      confirm: () => {
        confirms++;
        return Promise.resolve(true);
      },
    },
    {
      deleteAbandonedObject: () => {
        deletes++;
        return Promise.reject(new Error('Provider unavailable'));
      },
    },
    2,
    clock,
  );
  assert.equal(deletes, 1);
  assert.equal(confirms, 0);
  assert.deepEqual(result, { claimed: 2, confirmed: 0, deferred: 2 });
});
