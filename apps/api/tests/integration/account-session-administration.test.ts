import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import Fastify, { type FastifyError } from 'fastify';
import { createDatabase } from '../../src/foundation/database.js';
import { ApiError } from '../../src/foundation/errors.js';
import { sendError } from '../../src/foundation/http.js';
import { registerSessionAdministrationRoutes } from '../../src/modules/identity/session-administration-routes.js';

const adminUrl = process.env['BECOMUNA_ADMIN_URL'];
const supported = Boolean(
  adminUrl &&
  process.env['BECOMUNA_DISPOSABLE'] === '1' &&
  ['localhost', '127.0.0.1', '[::1]'].includes(new URL(adminUrl).hostname),
);
const schemaRoot = new URL(
  '../../../../packages/database/schema/',
  import.meta.url,
);
const digest = (value: string) =>
  createHash('sha256').update(value).digest('hex');

void test(
  'account session inventory and remote revocation use real restricted session authority',
  { skip: !supported },
  async () => {
    assert.ok(adminUrl);
    const suffix = randomBytes(6).toString('hex');
    const databaseName = 'becomuna_test_session_admin_' + suffix;
    const role = 'becomuna_session_admin_' + suffix;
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

    const app = Fastify({
      ajv: { customOptions: { removeAdditional: false } },
    });
    app.setErrorHandler((error: FastifyError, request, reply) => {
      if (error instanceof ApiError) return sendError(reply, request, error);
      return reply.status(error.validation ? 400 : 500).send({
        code: error.validation ? 'invalid_request' : 'internal_error',
        message: 'Session management request failed.',
        correlationId: request.id,
      });
    });
    let created = false;
    let createdRole = false;
    let db: ReturnType<typeof createDatabase> | undefined;

    try {
      psql(admin, ['-c', 'CREATE DATABASE ' + databaseName]);
      created = true;
      for (const file of [
        'schema.sql',
        'candidates/account-session-administration.sql',
      ]) {
        psql(databaseAdmin, ['-f', fileURLToPath(new URL(file, schemaRoot))]);
      }
      psql(admin, [
        '-c',
        'CREATE ROLE ' +
          role +
          " LOGIN PASSWORD '" +
          password +
          "' NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT",
      ]);
      createdRole = true;
      psql(databaseAdmin, [
        '-c',
        'GRANT becomuna_app TO ' +
          role +
          '; GRANT CONNECT ON DATABASE ' +
          databaseName +
          ' TO ' +
          role,
      ]);

      // Only bootstrap two synthetic identities; open each session through the
      // same canonical native session command used by identity authentication.
      const actors = [0, 1].map(() => ({
        person: randomUUID(),
        account: randomUUID(),
        grant: randomUUID(),
      }));
      const first = actors[0]!;
      const other = actors[1]!;
      for (const actor of actors) {
        psql(databaseAdmin, [
          '-c',
          `INSERT INTO persons(id,given_name,family_name,status) VALUES ('${actor.person}','Synthetic','Account','active');
         INSERT INTO accounts(id,status) VALUES ('${actor.account}','active');
         INSERT INTO account_person_grants(id,account_id,person_id,grant_kind,valid_from)
           VALUES ('${actor.grant}','${actor.account}','${actor.person}','self',now()-interval '2 minutes');
         INSERT INTO auth_identities(id,account_id,issuer,subject)
           VALUES ('${randomUUID()}','${actor.account}','session-admin-test','${actor.person}');`,
        ]);
      }
      function open(actor: typeof first) {
        const sessionId = randomUUID();
        const credential = randomBytes(32).toString('hex');
        psql(databaseAdmin, [
          '-c',
          `SET ROLE becomuna_app;
        SELECT * FROM becomuna_auth.open_native_session('session-admin-test','${actor.person}','${digest(credential)}',now()+interval '1 hour','${sessionId}','${randomUUID()}');
        RESET ROLE;`,
        ]);
        return { sessionId, credential };
      }

      const current = open(first);
      const remote = open(first);
      const unrelated = open(other);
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
      registerSessionAdministrationRoutes(app, db);
      await app.ready();

      const url = '/api/v1/auth/sessions';
      const headers = (credential: string) => ({
        authorization: 'Bearer ' + credential,
      });
      const inventory = (credential: string, suffix = '') =>
        app.inject({
          method: 'GET',
          url: url + suffix,
          headers: headers(credential),
        });
      const revoke = (credential: string, id: string) =>
        app.inject({
          method: 'DELETE',
          url: url + '/' + id,
          headers: headers(credential),
        });
      type Item = { id: string; current: boolean; [key: string]: unknown };
      type Page = { items: Item[]; nextCursor: string | null };

      const one = await inventory(current.credential, '?limit=1');
      assert.equal(one.statusCode, 200, one.body);
      assert.equal(one.headers['cache-control'], 'no-store');
      const firstPage = one.json<Page>();
      assert.equal(firstPage.items.length, 1);
      assert.ok(firstPage.nextCursor);
      const next = await inventory(
        current.credential,
        '?limit=1&cursor=' + firstPage.nextCursor,
      );
      assert.equal(next.statusCode, 200, next.body);
      const secondPage = next.json<Page>();
      assert.equal(secondPage.nextCursor, null);
      const items = [...firstPage.items, ...secondPage.items];
      assert.deepEqual(
        items.map((row) => row.id).sort(),
        [current.sessionId, remote.sessionId].sort(),
      );
      assert.equal(
        items.find((row) => row.id === current.sessionId)?.current,
        true,
      );
      assert.equal(
        items.find((row) => row.id === remote.sessionId)?.current,
        false,
      );
      for (const row of items) {
        assert.deepEqual(
          Object.keys(row).sort(),
          [
            'id',
            'authenticationMethod',
            'authenticatedAt',
            'lastRecordedActivityAt',
            'expiresAt',
            'current',
            'managedDevice',
            'sharedDevice',
          ].sort(),
        );
      }
      assert.equal(
        (await revoke(current.credential, unrelated.sessionId)).statusCode,
        404,
      );
      assert.equal(
        (await revoke(current.credential, current.sessionId)).statusCode,
        409,
      );
      assert.equal(
        (await inventory(unrelated.credential)).json<Page>().items.length,
        1,
      );
      assert.equal(
        (await revoke(current.credential, remote.sessionId)).statusCode,
        204,
      );
      assert.equal(
        (await revoke(current.credential, remote.sessionId)).statusCode,
        204,
      );
      assert.equal((await inventory(remote.credential)).statusCode, 401);
      assert.equal(
        (await inventory(current.credential)).json<Page>().items.length,
        1,
      );
      assert.equal(
        psql(databaseAdmin, [
          '-At',
          '-c',
          `SELECT count(*) FROM public.audit_events WHERE action='auth_session.revoked' AND object_id='${remote.sessionId}' AND auth_session_id='${current.sessionId}';`,
        ]),
        '1',
      );
      assert.equal(
        psql(databaseAdmin, [
          '-At',
          '-c',
          `SELECT count(*) FROM public.auth_session_contexts WHERE session_id='${remote.sessionId}' AND ended_at IS NULL;`,
        ]),
        '0',
      );

      // A session operating under delegated representation cannot manage the
      // actor's or represented person's login inventory.
      const delegate = open(first);
      const delegatedGrant = randomUUID();
      const delegatedCredential = randomBytes(32).toString('hex');
      psql(databaseAdmin, [
        '-c',
        `INSERT INTO account_person_grants(id,account_id,person_id,grant_kind,purpose,valid_from,valid_to)
        VALUES ('${delegatedGrant}','${first.account}','${other.person}','delegated_representation','session administration test',now()-interval '1 minute',now()+interval '30 minutes');
        SET ROLE becomuna_app;
        SELECT * FROM becomuna_auth.select_context('${delegate.sessionId}','${digest(delegate.credential)}','${delegatedGrant}','${digest(delegatedCredential)}','${randomUUID()}');
        RESET ROLE;`,
      ]);
      assert.equal((await inventory(delegatedCredential)).statusCode, 403);
      assert.equal(
        (await revoke(delegatedCredential, current.sessionId)).statusCode,
        403,
      );

      // Competing remote revocations serialize on the same two session rows.
      const competing = open(first);
      const outcomes = await Promise.all([
        revoke(current.credential, competing.sessionId),
        revoke(competing.credential, current.sessionId),
      ]);
      assert.deepEqual(
        outcomes.map((response) => response.statusCode).sort(),
        [204, 401],
      );
      assert.equal(
        psql(databaseAdmin, [
          '-At',
          '-c',
          `SELECT count(*) FROM public.auth_sessions WHERE id IN ('${current.sessionId}','${competing.sessionId}') AND revoked_at IS NOT NULL;`,
        ]),
        '1',
      );
      assert.equal((await inventory(unrelated.credential)).statusCode, 200);

      // Sign out of all other sessions keeps the caller and other accounts.
      const revokeOthers = (credential: string) =>
        app.inject({
          method: 'DELETE',
          url: url + '/others',
          headers: headers(credential),
        });
      const lead = open(first);
      const laptop = open(first);
      const phone = open(first);
      assert.equal((await revokeOthers(delegatedCredential)).statusCode, 403);
      const expected = Number(
        psql(databaseAdmin, [
          '-At',
          '-c',
          `SELECT count(*) FROM public.auth_sessions WHERE account_id='${first.account}' AND id<>'${lead.sessionId}' AND revoked_at IS NULL AND expires_at>now();`,
        ]),
      );
      assert.ok(expected >= 2);
      const everywhere = await revokeOthers(lead.credential);
      assert.equal(everywhere.statusCode, 200, everywhere.body);
      assert.equal(everywhere.headers['cache-control'], 'no-store');
      assert.deepEqual(everywhere.json(), { revokedCount: expected });
      assert.equal((await inventory(laptop.credential)).statusCode, 401);
      assert.equal((await inventory(phone.credential)).statusCode, 401);
      assert.equal((await revokeOthers(phone.credential)).statusCode, 401);
      const remaining = (await inventory(lead.credential)).json<Page>();
      assert.deepEqual(
        remaining.items.map((row) => row.id),
        [lead.sessionId],
      );
      assert.equal(
        (await inventory(unrelated.credential)).json<Page>().items.length,
        1,
      );
      assert.equal(
        psql(databaseAdmin, [
          '-At',
          '-c',
          `SELECT count(*) FROM public.audit_events WHERE action='auth_session.revoked' AND auth_session_id='${lead.sessionId}' AND details->>'scope'='all_other_sessions';`,
        ]),
        String(expected),
      );
      assert.equal(
        psql(databaseAdmin, [
          '-At',
          '-c',
          `SELECT count(*) FROM public.auth_session_contexts WHERE session_id IN ('${laptop.sessionId}','${phone.sessionId}') AND ended_at IS NULL;`,
        ]),
        '0',
      );
      // A retry has no second effect.
      assert.deepEqual((await revokeOthers(lead.credential)).json(), {
        revokedCount: 0,
      });
    } finally {
      try {
        await app.close();
        await db?.close();
      } finally {
        if (created)
          psql(admin, [
            '-c',
            'DROP DATABASE ' + databaseName + ' WITH (FORCE)',
          ]);
        if (createdRole) psql(admin, ['-c', 'DROP ROLE ' + role]);
      }
    }
  },
);
