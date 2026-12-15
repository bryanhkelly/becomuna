import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { readVerifiedJson } from '../src/modules/files/verified-json.js';

const bytes = Buffer.from('{"schemaVersion":"curriculum-plan/v1"}');
const object = {
  organizationId: '12345678-1234-4234-8234-123456789abc',
  assetId: '22345678-1234-4234-8234-123456789abc',
  contentType: 'application/json',
  size: bytes.length,
  sha256: createHash('sha256').update(bytes).digest('hex'),
};
const storage = { createDownload: () => 'https://storage.invalid/manifest' };

function response(body: Buffer, contentType = 'application/json') {
  return new Response(new Uint8Array(body), {
    status: 200,
    headers: {
      'content-type': contentType,
      'content-length': String(body.length),
    },
  });
}

void test('verifies manifest bytes before returning parsed JSON', async () => {
  const request: typeof fetch = (url, init) => {
    assert.equal(url, 'https://storage.invalid/manifest');
    assert.equal(init?.redirect, 'error');
    return Promise.resolve(response(bytes));
  };
  assert.deepEqual(await readVerifiedJson(storage, object, request), {
    schemaVersion: 'curriculum-plan/v1',
  });
});

void test('rejects substituted bytes, incorrect metadata and oversized declarations', async () => {
  const changed = Buffer.from(bytes);
  changed[2] = 65;
  await assert.rejects(
    readVerifiedJson(storage, object, () => Promise.resolve(response(changed))),
    /integrity mismatch/,
  );
  await assert.rejects(
    readVerifiedJson(storage, object, () =>
      Promise.resolve(response(bytes, 'text/plain')),
    ),
    /metadata mismatch/,
  );
  await assert.rejects(
    readVerifiedJson(storage, { ...object, size: 8_000_001 }, () => {
      assert.fail('Oversized manifest must not be downloaded');
    }),
    /Invalid managed JSON declaration/,
  );
});

void test('rejects malformed JSON after byte integrity verification', async () => {
  const malformed = Buffer.from('{');
  await assert.rejects(
    readVerifiedJson(
      storage,
      {
        ...object,
        size: malformed.length,
        sha256: createHash('sha256').update(malformed).digest('hex'),
      },
      () => Promise.resolve(response(malformed)),
    ),
    SyntaxError,
  );
});
