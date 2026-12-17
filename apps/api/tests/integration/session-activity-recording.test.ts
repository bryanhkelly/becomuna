import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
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
  'authenticated use advances last recorded session activity without reviving ended sessions',
  { skip: !supported },
  async () => {
    assert.ok(adminUrl);
    const suffix = randomBytes(6).toString('hex');
    const databaseName = 'becomuna_test_session_activity_' + suffix;
    const role = 'becomuna_session_activity_' + suffix;
    const password = randomBytes(24).toString('hex');
    const admin = new URL(adminUrl);
    admin.pathname = '/postgres';
    const databaseAdmin = new URL(admin);
    databaseAdmin.pathname = '/' + databaseName;
    const runtime = new URL(databaseAdmin);
    runtime.username = role;
    runtime.password = password;
    function psql(url: URL, args: string[]) {
      return execFileSync(
        'psql',
        ['-v', 'ON_ERROR_STOP=1', '-X', '-d', url.toString(), ...args],
        { encoding: 'utf8' },
      ).trim();
    }
    const scalar = (url: URL, sql: string) => psql(url, ['-At', '-c', sql]);

    const app = Fastify({
      ajv: { customOptions: { removeAdditional: false } },
    });
    app.setErrorHandler((error: FastifyError, request, reply) => {
      if (error instanceof ApiError) return sendError(reply, request, error);
      return reply.status(error.validation ? 400 : 500).send({
        code: error.validation ? 'invalid_request' : 'internal_error',
        message: 'Session activity request failed.',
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

      const person = randomUUID();
      const account = randomUUID();
      psql(databaseAdmin, [
        '-c',
        `INSERT INTO persons(id,given_name,family_name,status) VALUES ('${person}','Synthetic','Account','active');
         INSERT INTO accounts(id,status) VALUES ('${account}','active');
         INSERT INTO account_person_grants(id,account_id,person_id,grant_kind,valid_from)
           VALUES ('${randomUUID()}','${account}','${person}','self',now()-interval '2 minutes');
         INSERT INTO auth_identities(id,account_id,issuer,subject)
           VALUES ('${randomUUID()}','${account}','session-activity-test','${person}');`,
      ]);
      // Sessions open through the canonical native session command.
      function open(lifetime = '1 hour') {
        const sessionId = randomUUID();
        const credential = randomBytes(32).toString('hex');
        psql(databaseAdmin, [
          '-c',
          `SET ROLE becomuna_app;
        SELECT 1 FROM becomuna_auth.open_native_session('session-activity-test','${person}','${digest(credential)}',now()+interval '${lifetime}','${sessionId}','${randomUUID()}');
        RESET ROLE;`,
        ]);
        return { sessionId, credential };
      }
      // Recording runs as the restricted runtime login acting as becomuna_app.
      const record = (sessionId: string, credential: string, seconds = 1) =>
        scalar(
          runtime,
          `SET ROLE becomuna_app; SELECT coalesce(becomuna_auth.record_session_activity('${sessionId}','${digest(credential)}',${seconds})::text,'none');`,
        )
          .split('\n')
          .at(-1);
      const lastActivity = (sessionId: string) =>
        scalar(
          databaseAdmin,
          `SELECT last_activity_at FROM auth_sessions WHERE id='${sessionId}'`,
        );

      const active = open();
      const opened = lastActivity(active.sessionId);
      assert.equal(record(active.sessionId, active.credential), 'none');
      assert.equal(lastActivity(active.sessionId), opened);

      await delay(1_200);
      assert.notEqual(record(active.sessionId, active.credential), 'none');
      const advanced = lastActivity(active.sessionId);
      assert.ok(Date.parse(advanced) > Date.parse(opened));
      // Throttled: an immediate second request changes nothing.
      assert.equal(record(active.sessionId, active.credential), 'none');
      assert.equal(lastActivity(active.sessionId), advanced);

      // The credential must belong to the named session.
      const other = open();
      await delay(1_200);
      assert.equal(record(other.sessionId, active.credential), 'none');
      assert.equal(record(randomUUID(), active.credential), 'none');
      assert.equal(
        record(active.sessionId, randomBytes(32).toString('hex')),
        'none',
      );
      assert.throws(() =>
        scalar(
          runtime,
          `SET ROLE becomuna_app; UPDATE auth_sessions SET last_activity_at=now() WHERE id='${active.sessionId}';`,
        ),
      );

      // Revoked and expired sessions are never revived.
      const revoked = open();
      const revokedOpened = lastActivity(revoked.sessionId);
      psql(databaseAdmin, [
        '-c',
        `UPDATE auth_sessions SET revoked_at=clock_timestamp() WHERE id='${revoked.sessionId}'`,
      ]);
      await delay(1_200);
      assert.equal(record(revoked.sessionId, revoked.credential), 'none');
      assert.equal(lastActivity(revoked.sessionId), revokedOpened);

      const expiring = open('2 seconds');
      const expiringOpened = lastActivity(expiring.sessionId);
      await delay(2_500);
      assert.equal(record(expiring.sessionId, expiring.credential), 'none');
      assert.equal(lastActivity(expiring.sessionId), expiringOpened);

      // A held row lock (for example a revocation in progress) is skipped
      // rather than waited on, and nothing is recorded.
      const contended = open();
      await delay(1_200);
      const contendedOpened = lastActivity(contended.sessionId);
      const holder = spawn(
        'psql',
        ['-v', 'ON_ERROR_STOP=1', '-X', '-At', '-d', databaseAdmin.toString()],
        { stdio: ['pipe', 'pipe', 'inherit'] },
      );
      // Statements on stdin run one at a time, so the lock is reported while
      // it is still held.
      holder.stdin.end(
        `BEGIN;\nSELECT 'locked' FROM auth_sessions WHERE id='${contended.sessionId}' FOR UPDATE;\nSELECT pg_sleep(4);\nCOMMIT;\n`,
      );
      const finished = new Promise<number | null>((resolve) =>
        holder.on('close', resolve),
      );
      await new Promise<void>((resolve) =>
        holder.stdout.on('data', (chunk: Buffer) => {
          if (chunk.toString().includes('locked')) resolve();
        }),
      );
      const started = Date.now();
      assert.equal(record(contended.sessionId, contended.credential), 'none');
      assert.ok(Date.now() - started < 3_000, 'recording waited on the lock');
      assert.equal(await finished, 0);
      assert.equal(lastActivity(contended.sessionId), contendedOpened);

      // The account inventory reports the recorded activity.
      db = createDatabase({
        connectionString: runtime.toString(),
        runtimeRole: role,
        appRole: 'becomuna_app',
        databaseName,
        poolMax: 2,
      });
      registerSessionAdministrationRoutes(app, db);
      await app.ready();
      const inventory = await app.inject({
        method: 'GET',
        url: '/api/v1/auth/sessions',
        headers: { authorization: 'Bearer ' + active.credential },
      });
      assert.equal(inventory.statusCode, 200, inventory.body);
      const row = inventory
        .json<{
          items: { id: string; lastRecordedActivityAt: string }[];
        }>()
        .items.find((item) => item.id === active.sessionId);
      assert.ok(row);
      assert.equal(
        Date.parse(row.lastRecordedActivityAt),
        Date.parse(advanced),
      );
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
