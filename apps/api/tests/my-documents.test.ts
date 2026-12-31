import assert from 'node:assert/strict';
import test from 'node:test';
import Fastify from 'fastify';
import type { QueryResultRow } from 'pg';
import type { Database, Sql } from '../src/foundation/database.js';
import { ApiError } from '../src/foundation/errors.js';
import { registerMyDocumentRoutes } from '../src/modules/files/my-documents.js';

const id = (n: number) =>
  `10000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const row = (n: number) => ({
  item_key: `material:${id(n)}`,
  group_code: 'mine',
  source: 'material',
  title: `Pack ${n}`,
  file_name: 'pack.pdf',
  context: 'Harbor school',
  content_type: 'application/pdf',
  byte_size: 1000,
  updated_at: new Date('2026-12-30T12:00:00.123Z'),
  versions: null,
  document_id: id(n),
  record_id: id(n + 50),
  person_id: null,
  person_name: null,
  organization_id: id(90),
  operation_id: id(91),
  deployment_id: null,
  class_id: null,
  site_id: null,
  revision_id: null,
  place: '2026-12-30T12:00:00.123456Z',
});

/** The route with answered queries. What the database allows is proven by
 * scenarios/my_documents.sql. */
function fixture(represented = id(1)) {
  const asked: (readonly unknown[])[] = [];
  const sql: Sql = {
    query<T extends QueryResultRow>(
      text: string,
      values: readonly unknown[] = [],
    ) {
      let rows: QueryResultRow[] = [];
      if (text.includes('resolve_session'))
        rows = [
          {
            session_id: id(1),
            account_id: id(1),
            actor_person_id: id(1),
            represented_person_id: represented,
            grant_id: id(1),
            grant_kind: represented === id(1) ? 'self' : 'guardian',
            given_name: 'Test',
            family_name: 'Actor',
            expires_at: new Date(Date.now() + 60_000),
            authentication_method: 'test',
            allowed: true,
          },
        ];
      else if (text.includes('find_documents')) {
        asked.push(values);
        // One more than was asked for, as the database reads it.
        rows = [1, 2, 3].map(row).slice(0, Number(values[5]));
      }
      return Promise.resolve({
        rows: rows as T[],
        rowCount: rows.length,
        command: '',
        oid: 0,
        fields: [],
      });
    },
  };
  const database: Database = {
    run: (_context, work) => work(sql),
    readiness: () => Promise.reject(new Error('not used')),
    close: () => Promise.resolve(),
  };
  const app = Fastify({ logger: false });
  app.setErrorHandler((error, request, reply) => {
    const known = error instanceof ApiError;
    return reply.status(known ? error.statusCode : 400).send({
      code: known ? error.code : 'invalid_request',
      message: known ? error.message : 'The request could not be validated.',
      correlationId: request.id,
    });
  });
  registerMyDocumentRoutes(app, database);
  const get = (query = '', authorization = 'Bearer synthetic-credential') =>
    app.inject({
      method: 'GET',
      url: `/api/v1/me/documents${query}`,
      headers: authorization ? { authorization } : {},
    });
  return { app, asked, get };
}

void test('documents are read a page at a time from an exact place', async () => {
  const f = fixture();
  try {
    const first = await f.get('?limit=2&group=mine&query=%20pack%20');
    assert.equal(first.statusCode, 200, first.body);
    assert.equal(first.headers['cache-control'], 'private, no-store');
    const page = first.json<{
      items: { key: string; documentId: string; updatedAt: string }[];
      nextCursor: string;
    }>();
    assert.deepEqual(
      page.items.map((item) => [item.key, item.documentId]),
      [
        [`material:${id(1)}`, id(1)],
        [`material:${id(2)}`, id(2)],
      ],
    );
    assert.equal(page.items[0]?.updatedAt, '2026-12-30T12:00:00.123Z');
    assert.deepEqual(f.asked[0]?.slice(3), [
      'mine',
      'pack',
      3,
      null,
      null,
      null,
      null,
    ]);
    const cursor = encodeURIComponent(page.nextCursor);
    assert.equal(
      (await f.get(`?limit=2&group=mine&cursor=${cursor}`)).statusCode,
      200,
    );
    assert.deepEqual(f.asked[1]?.slice(6, 8), [
      '2026-12-30T12:00:00.123456Z',
      `material:${id(2)}`,
    ]);
    // A place in one group is not a place in another.
    assert.equal(
      (await f.get(`?limit=2&group=shared&cursor=${cursor}`)).statusCode,
      400,
    );
    assert.equal((await f.get('?group=health')).statusCode, 400);
    assert.equal(f.asked.length, 2);

    // One record's list is asked for by its own id, and has its own places.
    const person = `?limit=2&group=mine&personId=${id(7)}`;
    assert.equal((await f.get(person)).statusCode, 200);
    assert.deepEqual(f.asked[2]?.slice(8), [id(7), null]);
    assert.equal((await f.get(`${person}&cursor=${cursor}`)).statusCode, 400);
    assert.equal((await f.get('?classId=biology')).statusCode, 400);
    assert.equal(f.asked.length, 3);
  } finally {
    await f.app.close();
  }
});

void test('the list is read only by the person themselves', async () => {
  const f = fixture(id(2));
  try {
    assert.equal((await f.get()).statusCode, 403);
    assert.equal((await f.get('', '')).statusCode, 401);
    assert.equal(f.asked.length, 0);
  } finally {
    await f.app.close();
  }
});
