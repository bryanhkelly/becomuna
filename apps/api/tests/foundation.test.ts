import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import Fastify from 'fastify';
import { loadConfig, proxyTrust } from '../src/config.js';
import {
  ApiError,
  requireMutationResult,
  requireVisibleResult,
  translateDatabaseError,
} from '../src/foundation/errors.js';
import {
  type Principal,
  requireOperationWorkspace,
} from '../src/foundation/context.js';
import {
  collectionSchemaOf,
  decodeCursor,
  encodeCursor,
  idempotencyKeySchema,
  pageOf,
  uuidSchema,
} from '../src/foundation/http.js';
import {
  baselineModelSha256,
  baselineSchemaSha256,
  foundationSchemaSha256,
  requestContextSchemaSha256,
} from '../src/foundation/migration-state.js';

void test('fails closed when production identity or database configuration is missing', () => {
  assert.throws(() => loadConfig({ NODE_ENV: 'production' }), /DATABASE_URL/);
});

void test('keeps contract generation config valid without credentials', () => {
  const config = loadConfig({ NODE_ENV: 'test', LOG_LEVEL: 'fatal' });
  assert.equal(config.DATABASE_URL, undefined);
  assert.equal(config.OIDC_ISSUER, undefined);
  assert.equal(config.RUNTIME_ROLE, 'becomuna_api_runtime');
});

void test('trusts the configured proxies for the client address', async () => {
  const base = { NODE_ENV: 'test', LOG_LEVEL: 'fatal' } as const;
  assert.equal(proxyTrust(loadConfig(base)), false);
  assert.throws(
    () => loadConfig({ ...base, TRUST_PROXY: 'yes' }),
    /TRUST_PROXY/,
  );
  assert.deepEqual(
    proxyTrust(loadConfig({ ...base, TRUST_PROXY: '10.0.0.0/8, 127.0.0.1' })),
    ['10.0.0.0/8', '127.0.0.1'],
  );
  const addressFor = async (trust: ReturnType<typeof proxyTrust>) => {
    const app = Fastify({ trustProxy: trust });
    app.get('/ip', (request) => ({ ip: request.ip }));
    const response = await app.inject({
      url: '/ip',
      remoteAddress: '10.1.1.1',
      headers: {
        // What the client claims, the client, and two of Render's proxies.
        'x-forwarded-for': '203.0.113.9, 198.51.100.4, 172.68.1.1, 10.193.1.1',
      },
    });
    await app.close();
    return response.json<{ ip: string }>().ip;
  };
  // Render's three proxies; the client cannot choose its address by
  // prefixing X-Forwarded-For.
  assert.equal(
    await addressFor(proxyTrust(loadConfig({ ...base, RENDER: 'true' }))),
    '198.51.100.4',
  );
  assert.equal(
    await addressFor(proxyTrust(loadConfig({ ...base, TRUST_PROXY: '1' }))),
    '10.193.1.1',
  );
  assert.equal(await addressFor(proxyTrust(loadConfig(base))), '10.1.1.1');
});

void test('keeps the original failure behind a server error', () => {
  const failure = new TypeError('cannot read properties of undefined');
  const translated = translateDatabaseError(failure);
  assert.equal(translated.statusCode, 500);
  assert.equal(translated.message.includes('undefined'), false);
  assert.equal(translated.cause, failure);
  const forbidden = translateDatabaseError({ code: '42501', message: 'x' });
  assert.equal(forbidden.cause, undefined);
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

  const overlap = translateDatabaseError({
    code: '23P01',
    message:
      'conflicting key value violates exclusion constraint "resource_reservations_space_no_overlap"',
  });
  assert.equal(overlap.statusCode, 409);
  assert.equal(overlap.code, 'conflict');
  assert.equal(overlap.message.includes('resource_reservations'), false);

  for (const [message, shown] of [
    ['conference slot is during a class', 'You have a class at that time.'],
    [
      'conference slot overlaps another',
      'You already offer a conference at that time.',
    ],
  ]) {
    const conference = translateDatabaseError({ code: '23P01', message });
    assert.equal(conference.statusCode, 409);
    assert.equal(conference.code, 'conflict');
    assert.equal(conference.message, shown);
  }

  const badCursor = translateDatabaseError({
    code: '22023',
    message: 'Invalid cursor',
  });
  assert.equal(badCursor.statusCode, 400);
  assert.equal(badCursor.code, 'invalid_request');
  assert.equal(badCursor.message.includes('cursor'), false);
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

void test('rejects noncanonical cursor encodings instead of ignoring suffixes', () => {
  const id = 'f1000000-0000-4000-8000-000000000035';
  const cursor = encodeCursor(id);
  assert.equal(decodeCursor(cursor), id);
  for (const malformed of [cursor + '!', cursor + '=', ' ' + cursor]) {
    assert.throws(() => decodeCursor(malformed), /validated/);
  }
});

void test('visible and mutation results preserve distinct absence errors', () => {
  const row = { id: 'record' };
  assert.equal(requireVisibleResult([row]), row);
  assert.equal(requireMutationResult([row]), row);
  assert.throws(
    () => requireVisibleResult([]),
    (error: unknown) =>
      error instanceof ApiError &&
      error.statusCode === 404 &&
      error.code === 'not_found',
  );
  assert.throws(
    () => requireMutationResult([]),
    (error: unknown) =>
      error instanceof ApiError &&
      error.statusCode === 500 &&
      error.code === 'internal_error',
  );
});

void test('operation membership is checked after workspace selection', () => {
  const operationId = 'f1000000-0000-4000-8000-000000000035';
  const principal = {
    workspace: {
      state: 'resolved',
      operationIds: [operationId],
    },
  } as Principal;
  assert.doesNotThrow(() => requireOperationWorkspace(principal, operationId));
  assert.throws(
    () => requireOperationWorkspace(principal, 'other'),
    (error: unknown) => error instanceof ApiError && error.code === 'not_found',
  );
  principal.workspace.state = 'selection_required';
  assert.throws(
    () => requireOperationWorkspace(principal, operationId),
    (error: unknown) =>
      error instanceof ApiError && error.code === 'context_required',
  );
});

void test('collection and command-key schemas preserve the shared contract', () => {
  assert.deepEqual(collectionSchemaOf(uuidSchema), {
    type: 'object',
    additionalProperties: false,
    required: ['items', 'nextCursor'],
    properties: {
      items: { type: 'array', items: uuidSchema },
      nextCursor: { type: 'string', nullable: true },
    },
  });
  const pattern = new RegExp(idempotencyKeySchema.pattern);
  assert.equal(pattern.test('phase04:command-01'), true);
  assert.equal(pattern.test('short'), false);
  assert.equal(pattern.test('invalid key'), false);
});

void test('frozen migration artifacts match the manifest independently of the current model', () => {
  const digest = (relative: string) =>
    createHash('sha256')
      .update(readFileSync(fileURLToPath(new URL(relative, import.meta.url))))
      .digest('hex');
  const manifest = JSON.parse(
    readFileSync(
      fileURLToPath(
        new URL(
          '../../../packages/database/schema/migrations/manifest.json',
          import.meta.url,
        ),
      ),
      'utf8',
    ),
  ) as {
    migrations: Array<{
      version: string;
      schemaSha256: string;
      modelSha256: string;
      artifact: string;
    }>;
  };
  const pinned = Object.fromEntries(
    manifest.migrations.map((migration) => [migration.version, migration]),
  );
  assert.equal(pinned['0001-v047']?.modelSha256, baselineModelSha256);
  assert.equal(pinned['0001-v047']?.schemaSha256, baselineSchemaSha256);
  assert.equal(
    pinned['0002-api-foundation']?.schemaSha256,
    foundationSchemaSha256,
  );
  assert.equal(
    pinned['0003-request-context']?.schemaSha256,
    requestContextSchemaSha256,
  );
  for (const migration of manifest.migrations) {
    assert.equal(
      digest(
        `../../../packages/database/schema/migrations/${migration.artifact}`,
      ),
      migration.schemaSha256,
    );
  }
  assert.equal(
    digest('../../../packages/database/schema/api_foundation.sql'),
    foundationSchemaSha256,
  );
  const runner = readFileSync(
    fileURLToPath(new URL('../../../scripts/db-migrate.mjs', import.meta.url)),
    'utf8',
  );
  assert.equal(runner.includes('logical-model.json'), false);
});
