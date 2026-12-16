import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import Fastify, { type FastifyError } from 'fastify';
import { createDatabase } from '../../src/foundation/database.js';
import { ApiError } from '../../src/foundation/errors.js';
import { sendError } from '../../src/foundation/http.js';
import { registerProductActivityRoutes } from '../../src/modules/product-activity/routes.js';

const adminUrl = process.env['BECOMUNA_ADMIN_URL'];
const disposable = process.env['BECOMUNA_DISPOSABLE'] === '1';
const supported = Boolean(
  adminUrl &&
    disposable &&
    ['localhost', '127.0.0.1', '[::1]'].includes(new URL(adminUrl).hostname),
);
const schemaRoot = new URL(
  '../../../../packages/database/schema/',
  import.meta.url,
);

function digest(value: string) {
  return createHash('sha256').update(value).digest('hex');
}

/** Candidate-only isolated PostgreSQL rehearsal. Never points at primary,
 * modifies an existing runtime role, or calls the production app. */
void test(
  'activity HTTP ingestion persists, replays and reads back under restricted credentials',
  { skip: !supported },
  async () => {
    assert.ok(adminUrl);
    const suffix = randomBytes(6).toString('hex');
    const databaseName = 'becomuna_test_activity_' + suffix;
    const role = 'becomuna_activity_runtime_' + suffix;
    const password = randomBytes(24).toString('hex');
    const admin = new URL(adminUrl);
    admin.pathname = '/postgres';
    const databaseAdmin = new URL(admin);
    databaseAdmin.pathname = '/' + databaseName;

    function psql(url: URL, args: string[]) {
      return execFileSync(
        'psql',
        ['-v', 'ON_ERROR_STOP=1', '-X', '-d', url.toString(), ...args],
        { encoding: 'utf8' },
      ).trim();
    }

    let created = false;
    let createdRole = false;
    let db: ReturnType<typeof createDatabase> | undefined;
    const app = Fastify({ ajv: { customOptions: { removeAdditional: false } } });
    app.setErrorHandler((error: FastifyError, request, reply) => {
      if (error instanceof ApiError) return sendError(reply, request, error);
      return reply.status(error.validation ? 400 : 500).send({
        code: error.validation ? 'invalid_request' : 'internal_error',
        message: 'The activity request failed.',
        correlationId: request.id,
      });
    });

    const actors = [0, 1].map(() => {
      const credential = randomBytes(32).toString('hex');
      return {
        credential,
        actorId: randomUUID(),
        accountId: randomUUID(),
        sessionId: randomUUID(),
        grantId: randomUUID(),
        contextId: randomUUID(),
      };
    });
    const first = actors[0]!;
    const second = actors[1]!;
    try {
      psql(admin, ['-c', 'CREATE DATABASE ' + databaseName]);
      created = true;
      for (const file of [
        'schema.sql',
        'candidates/product-activity-candidate.sql',
      ]) {
        psql(databaseAdmin, [
          '-f',
          fileURLToPath(new URL(file, schemaRoot)),
        ]);
      }
      psql(admin, [
        '-c',
        'CREATE ROLE ' + role +
          " LOGIN PASSWORD '" + password +
          "' NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT",
      ]);
      createdRole = true;
      psql(databaseAdmin, [
        '-c',
        'GRANT becomuna_app TO ' + role +
          '; GRANT CONNECT ON DATABASE ' + databaseName + ' TO ' + role,
      ]);
      for (const actor of actors) {
        psql(databaseAdmin, [
          '-c',
          `INSERT INTO persons(id,given_name,family_name,status)
            VALUES ('${actor.actorId}','Synthetic','Learner','active');
          INSERT INTO accounts(id,status) VALUES ('${actor.accountId}','active');
          INSERT INTO account_person_grants(id,account_id,person_id,grant_kind,valid_from)
            VALUES ('${actor.grantId}','${actor.accountId}','${actor.actorId}','self',now()-interval '2 minutes');
          INSERT INTO auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,
            authenticated_at,last_activity_at,authentication_method)
            VALUES ('${actor.sessionId}','${actor.accountId}','${digest(actor.credential)}',
              now()+interval '1 hour','${actor.actorId}','${actor.grantId}',
              now()-interval '1 minute',now()-interval '1 minute','password');
          INSERT INTO auth_session_contexts(id,session_id,account_id,represented_person_id,
            representation_grant_id,mode,grant_kind,valid_from)
            VALUES ('${actor.contextId}','${actor.sessionId}','${actor.accountId}','${actor.actorId}',
              '${actor.grantId}','self','self',now()-interval '1 minute');`,
        ]);
      }
      const runtime = new URL(databaseAdmin);
      runtime.username = role;
      runtime.password = password;
      db = createDatabase({
        connectionString: runtime.toString(),
        runtimeRole: role,
        appRole: 'becomuna_app',
        databaseName,
        poolMax: 2,
      });
      registerProductActivityRoutes(app, db);
      await app.ready();
      const url = '/api/v1/me/activity-events';
      const headers = { authorization: 'Bearer ' + first.credential };
      const batch = {
        sessionId: first.sessionId,
        grantId: first.grantId,
        clientInstanceId: randomUUID(),
        events: [
          { eventId: randomUUID(), kind: 'page_view', pageId: 'me.activity' },
          {
            eventId: randomUUID(),
            kind: 'action',
            pageId: 'me.activity',
            actionId: 'me.activity.next',
          },
        ],
      };
      const write = () => app.inject({ method: 'POST', url, headers, payload: batch });
      const accepted = await write();
      assert.equal(accepted.statusCode, 200, accepted.body);
      const receipt = accepted.json<{ items: { eventId: string; id: string }[] }>();
      assert.equal(receipt.items.length, 2);
      const replay = await write();
      assert.equal(replay.statusCode, 200, replay.body);
      assert.deepEqual(replay.json(), receipt);
      const history = await app.inject({ method: 'GET', url, headers });
      assert.equal(history.statusCode, 200, history.body);
      const rows = history.json<{ items: { id: string; pageId: string; kind: string }[] }>().items;
      assert.deepEqual(
        rows.map((row) => row.id).sort(),
        receipt.items.map((item) => item.id).sort(),
      );
      assert.ok(rows.every((row) => row.pageId === 'me.activity'));

      const other = await app.inject({
        method: 'GET',
        url,
        headers: { authorization: 'Bearer ' + second.credential },
      });
      assert.equal(other.statusCode, 200, other.body);
      assert.deepEqual(other.json(), { items: [] });
      const stale = await app.inject({
        method: 'POST',
        url,
        headers,
        payload: { ...batch, grantId: second.grantId },
      });
      assert.equal(stale.statusCode, 409);
      const invalid = await app.inject({
        method: 'POST',
        url,
        headers,
        payload: {
          ...batch,
          events: [{ ...batch.events[0], pageId: '/private/secret' }],
        },
      });
      assert.equal(invalid.statusCode, 400);
      assert.equal(
        psql(databaseAdmin, [
          '-At',
          '-c',
          'SELECT count(*) FROM public.product_activity_events',
        ]),
        '2',
      );
      psql(databaseAdmin, [
        '-c',
        `UPDATE auth_sessions SET revoked_at=now() WHERE id='${first.sessionId}'`,
      ]);
      const revoked = await app.inject({ method: 'GET', url, headers });
      assert.equal(revoked.statusCode, 401);
    } finally {
      try {
        await app.close();
        await db?.close();
      } finally {
        if (created) {
          psql(admin, ['-c', 'DROP DATABASE ' + databaseName + ' WITH (FORCE)']);
        }
        if (createdRole) psql(admin, ['-c', 'DROP ROLE ' + role]);
      }
    }
  },
);
