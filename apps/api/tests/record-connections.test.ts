import assert from 'node:assert/strict';
import test from 'node:test';
import Fastify from 'fastify';
import type { QueryResultRow } from 'pg';
import type { Database, Sql } from '../src/foundation/database.js';
import { ApiError } from '../src/foundation/errors.js';
import { registerRecordConnectionRoutes } from '../src/modules/people/record-connections.js';

const id = (n: number) =>
  `10000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
/** The routes with answered queries. What the database allows is proven by
 * scenarios/related_records.sql. */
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
      else if (text.includes('related_records')) {
        asked.push(values);
        rows = [{ kind: 'site', id: id(3), title: 'North hall', total: 1 }];
      } else if (text.includes('record_history')) {
        asked.push(values);
        rows = [
          {
            event_key: `program.published:${id(4)}`,
            happened_at: new Date('2026-12-30T12:00:00Z'),
            event: 'program.published',
            subject: '2',
            actor_name: 'Dana Ruiz',
          },
        ];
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
  registerRecordConnectionRoutes(app, database);
  const get = (path: string, authorization = 'Bearer synthetic-credential') =>
    app.inject({
      method: 'GET',
      url: `/api/v1/me/records/${path}`,
      headers: authorization ? { authorization } : {},
    });
  return { app, asked, get };
}

void test('a record names what it is connected to and what happened', async () => {
  const f = fixture();
  try {
    const place = `organizationId=${id(9)}`;
    const related = await f.get(`program/${id(2)}/related?${place}`);
    assert.equal(related.statusCode, 200, related.body);
    assert.equal(related.headers['cache-control'], 'private, no-store');
    assert.deepEqual(related.json(), {
      items: [{ kind: 'site', id: id(3), title: 'North hall', total: 1 }],
    });
    const history = await f.get(`program/${id(2)}/history?${place}`);
    assert.equal(history.statusCode, 200, history.body);
    assert.deepEqual(history.json(), {
      items: [
        {
          key: `program.published:${id(4)}`,
          occurredAt: '2026-12-30T12:00:00.000Z',
          event: 'program.published',
          subject: '2',
          actorName: 'Dana Ruiz',
        },
      ],
    });
    for (const values of f.asked)
      assert.deepEqual(values.slice(2), [id(9), 'program', id(2)]);
    // An applicant has no organization of their own to name.
    assert.equal((await f.get(`application/${id(2)}/history`)).statusCode, 200);
    assert.deepEqual(f.asked[2]?.slice(2), [null, 'application', id(2)]);
    assert.equal((await f.get(`program/${id(2)}/related`)).statusCode, 400);
    assert.equal(
      (await f.get(`health/${id(2)}/history?${place}`)).statusCode,
      400,
    );
    assert.equal(f.asked.length, 3);
  } finally {
    await f.app.close();
  }
});

void test('both reads belong to the signed-in person', async () => {
  const f = fixture(id(2));
  try {
    const path = `class/${id(2)}/history?organizationId=${id(9)}`;
    assert.equal((await f.get(path)).statusCode, 403);
    assert.equal((await f.get(path, '')).statusCode, 401);
    assert.equal(f.asked.length, 0);
  } finally {
    await f.app.close();
  }
});
