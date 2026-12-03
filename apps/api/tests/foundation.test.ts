import assert from 'node:assert/strict';
import test from 'node:test';
import { loadConfig } from '../src/config.js';
import { translateDatabaseError } from '../src/foundation/errors.js';
import { decodeCursor, encodeCursor, pageOf } from '../src/foundation/http.js';

void test('fails closed when production identity or database configuration is missing', () => {
  assert.throws(() => loadConfig({ NODE_ENV: 'production' }), /DATABASE_URL/);
});

void test('keeps contract generation config valid without credentials', () => {
  const config = loadConfig({ NODE_ENV: 'test', LOG_LEVEL: 'fatal' });
  assert.equal(config.DATABASE_URL, undefined);
  assert.equal(config.OIDC_ISSUER, undefined);
  assert.equal(config.RUNTIME_ROLE, 'becomuna_api_runtime');
});

void test('translates database failures without echoing database text', () => {
  const missing = translateDatabaseError({
    code: '42501',
    message: 'identity not bound',
  });
  assert.equal(missing.statusCode, 403);
  assert.equal(missing.code, 'forbidden');
  assert.equal(missing.message.includes('identity not bound'), false);

  const stale = translateDatabaseError({
    code: '40001',
    message: 'grade revision conflict',
  });
  assert.equal(stale.code, 'conflict_revision');

  const capacity = translateDatabaseError({
    code: '23514',
    message: 'conference capacity exceeded',
  });
  assert.equal(capacity.statusCode, 409);
  assert.equal(capacity.code, 'conflict');
  assert.equal(capacity.message.includes('conference'), false);
});

void test('pages on the ordering key rather than a display identifier', () => {
  const enrollment = 'f1000000-0000-4000-8000-000000000035';
  const page = pageOf(
    [
      { id: 'f1000000-0000-4000-8000-000000000030', cursor: enrollment },
      {
        id: 'f1000000-0000-4000-8000-000000000031',
        cursor: 'f1000000-0000-4000-8000-000000000036',
      },
    ],
    1,
    (row) => row.cursor,
  );
  assert.equal(page.items.length, 1);
  assert.equal(decodeCursor(page.nextCursor ?? ''), enrollment);
  assert.equal(encodeCursor(enrollment), page.nextCursor);
});

void test('rejects a cursor that is not an opaque identifier', () => {
  assert.throws(() => decodeCursor(encodeCursor('not-a-uuid')), /validated/);
});
