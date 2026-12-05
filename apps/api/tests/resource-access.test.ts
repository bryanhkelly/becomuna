import assert from 'node:assert/strict';
import test from 'node:test';
import {
  openResourceAccess,
  sealResourceAccess,
} from '../src/foundation/resource-access.js';

const context = {
  organizationId: 'fixture-owner',
  resourceId: 'fixture-resource',
  versionId: 'fixture-version',
};
const keys = {
  keyId: 'test-key',
  encryptionKey: Buffer.alloc(32, 1),
  fingerprintKey: Buffer.alloc(32, 2),
};
const url = 'https://zoom.us/j/12345678901?pwd=fixture-secret';

void test('resource access uses randomized envelopes and stable replay fingerprints', () => {
  const first = sealResourceAccess(url, context, keys);
  const second = sealResourceAccess(url, context, keys);
  assert.notEqual(first.envelope, second.envelope);
  assert.equal(first.fingerprint, second.fingerprint);
  assert.match(first.fingerprint, /^[a-f0-9]{64}$/);
  assert.equal(first.envelope.includes('fixture-secret'), false);
  assert.equal(openResourceAccess(first.envelope, context, keys), url);
  assert.notEqual(
    first.fingerprint,
    sealResourceAccess(url + 'x', context, keys).fingerprint,
  );
});

void test('resource access is bound to owner, resource and version', () => {
  const { envelope, fingerprint } = sealResourceAccess(url, context, keys);
  for (const name of ['organizationId', 'resourceId', 'versionId'] as const) {
    const different = { ...context, [name]: 'different' };
    assert.throws(() => openResourceAccess(envelope, different, keys));
    assert.notEqual(
      sealResourceAccess(url, different, keys).fingerprint,
      fingerprint,
    );
  }
});

void test('tampered or wrong-key envelopes fail with sanitized errors', () => {
  const { envelope } = sealResourceAccess(url, context, keys);
  const parts = envelope.split('.');
  const encrypted = parts[3] ?? '';
  parts[3] = (encrypted.startsWith('A') ? 'B' : 'A') + encrypted.slice(1);
  const wrongKey = { ...keys, encryptionKey: Buffer.alloc(32, 3) };
  for (const candidate of [parts.join('.'), 'v1.invalid', envelope + '.x']) {
    assert.throws(
      () => openResourceAccess(candidate, context, keys),
      /Resource access material is unavailable/,
    );
  }
  assert.throws(
    () => openResourceAccess(envelope, context, wrongKey),
    /Resource access material is unavailable/,
  );
});

void test('independent encryption and fingerprint keys are mandatory', () => {
  assert.throws(() =>
    sealResourceAccess(url, context, {
      ...keys,
      fingerprintKey: keys.encryptionKey,
    }),
  );
});
