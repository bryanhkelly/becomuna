import assert from 'node:assert/strict';
import test from 'node:test';
import { loadFileStorage } from '../src/modules/files/configuration.js';

const config = {
  R2_ACCOUNT_ID: 'a'.repeat(32),
  R2_BUCKET: 'private-files',
  R2_ACCESS_KEY_ID: 'synthetic-key',
  R2_SECRET_ACCESS_KEY: 'synthetic-secret',
  R2_NAMESPACE: 'isolated-test',
};

void test('storage configuration has no synthetic fallback', () => {
  assert.equal(loadFileStorage({}), undefined);
  assert.throws(
    () => loadFileStorage({ R2_SESSION_TOKEN: 'synthetic-token' }),
    /incomplete/,
  );
  assert.throws(
    () => loadFileStorage({ ...config, R2_SECRET_ACCESS_KEY: '' }),
    /incomplete/,
  );
  assert.throws(
    () => loadFileStorage({ ...config, R2_NAMESPACE: '../production' }),
    /invalid/,
  );
  assert.throws(
    () => loadFileStorage({ FILE_STORAGE_PROVIDER: 'r2' }),
    /incomplete/,
  );
  assert.throws(
    () => loadFileStorage({ ...config, FILE_STORAGE_PROVIDER: 'other' }),
    /unsupported/,
  );
  assert.ok(loadFileStorage(config));
  assert.ok(loadFileStorage({ ...config, FILE_STORAGE_PROVIDER: 'r2' }));
});
