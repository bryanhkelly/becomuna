import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import pg from 'pg';
import {
  disposableRun,
  ISSUER,
  startDisposableApi,
  type DisposableApi,
} from './support/disposable-api.js';

const DATABASE = 'becomuna_test_session_activity_recording';
/** Milo, a seeded learner whose account has only its self grant. */
const SUBJECT = 'learner-b';
const digest = (value: string) =>
  createHash('sha256').update(value).digest('hex');

void test(
  'authenticated use advances last recorded session activity without reviving ended sessions',
  disposableRun,
  async () => {
    let api: DisposableApi | undefined;
    const clients: pg.Client[] = [];
    try {
      api = await startDisposableApi({ database: DATABASE, poolMax: 2 });
      const { client, credentials, database } = api;
      /** A connection as the restricted runtime login acting as becomuna_app. */
      const connect = async () => {
        const connection = new pg.Client({
          connectionString: database.runtimeUrl,
        });
        clients.push(connection);
        await connection.connect();
        await connection.query('SET ROLE becomuna_app');
        return connection;
      };
      const runtime = await connect();
      // Sessions open through the canonical native session command.
      function open(lifetime = '1 hour') {
        const sessionId = randomUUID();
        const credential = randomBytes(32).toString('hex');
        database.admin(
          `SET ROLE becomuna_app;
        SELECT 1 FROM becomuna_auth.open_native_session('${ISSUER}','${SUBJECT}','${digest(credential)}',now()+interval '${lifetime}','${sessionId}','${randomUUID()}');
        RESET ROLE;`,
        );
        return { sessionId, credential };
      }
      // Recording runs as the restricted runtime login acting as becomuna_app.
      const recordOn = async (
        connection: pg.Client,
        sessionId: string,
        credential: string,
        seconds = 1,
      ) =>
        (
          await connection.query<{ recorded: string }>(
            `SELECT coalesce(becomuna_auth.record_session_activity('${sessionId}','${digest(credential)}',${seconds})::text,'none') AS recorded`,
          )
        ).rows[0]?.recorded;
      const record = (sessionId: string, credential: string, seconds = 1) =>
        recordOn(runtime, sessionId, credential, seconds);
      const lastActivity = (sessionId: string) =>
        database.read(
          `SELECT last_activity_at FROM auth_sessions WHERE id='${sessionId}'`,
        );

      const active = open();
      const opened = lastActivity(active.sessionId);
      assert.equal(await record(active.sessionId, active.credential), 'none');
      assert.equal(lastActivity(active.sessionId), opened);

      await delay(1_200);
      assert.notEqual(
        await record(active.sessionId, active.credential),
        'none',
      );
      const advanced = lastActivity(active.sessionId);
      assert.ok(Date.parse(advanced) > Date.parse(opened));
      // Throttled: an immediate second request changes nothing.
      assert.equal(await record(active.sessionId, active.credential), 'none');
      assert.equal(lastActivity(active.sessionId), advanced);

      // The credential must belong to the named session.
      const other = open();
      await delay(1_200);
      assert.equal(await record(other.sessionId, active.credential), 'none');
      assert.equal(await record(randomUUID(), active.credential), 'none');
      assert.equal(
        await record(active.sessionId, randomBytes(32).toString('hex')),
        'none',
      );
      await assert.rejects(
        runtime.query(
          `UPDATE auth_sessions SET last_activity_at=now() WHERE id='${active.sessionId}'`,
        ),
        /permission denied/,
      );

      // Revoked and expired sessions are never revived.
      const revoked = open();
      const revokedOpened = lastActivity(revoked.sessionId);
      // The account owner signs it out from the active session.
      credentials.replace(active.credential);
      const signedOut = await client.DELETE(
        '/api/v1/auth/sessions/{sessionId}',
        {
          params: { path: { sessionId: revoked.sessionId } },
        },
      );
      assert.equal(
        signedOut.response.status,
        204,
        JSON.stringify(signedOut.error),
      );
      assert.notEqual(
        database.read(
          `SELECT revoked_at FROM auth_sessions WHERE id='${revoked.sessionId}'`,
        ),
        '',
      );
      await delay(1_200);
      assert.equal(await record(revoked.sessionId, revoked.credential), 'none');
      assert.equal(lastActivity(revoked.sessionId), revokedOpened);

      const expiring = open('2 seconds');
      const expiringOpened = lastActivity(expiring.sessionId);
      await delay(2_500);
      assert.equal(
        await record(expiring.sessionId, expiring.credential),
        'none',
      );
      assert.equal(lastActivity(expiring.sessionId), expiringOpened);

      // A held row lock (for example a revocation in progress) is skipped
      // rather than waited on, and nothing is recorded.
      const contended = open();
      await delay(1_200);
      const contendedOpened = lastActivity(contended.sessionId);
      // Another request holds the session row: its own recording has locked
      // it, and its transaction stays open for four seconds, then rolls back.
      const holder = await connect();
      await holder.query('BEGIN');
      assert.notEqual(
        await recordOn(holder, contended.sessionId, contended.credential),
        'none',
      );
      const finished = delay(4_000).then(() => holder.query('ROLLBACK'));
      const started = Date.now();
      assert.equal(
        await record(contended.sessionId, contended.credential),
        'none',
      );
      assert.ok(Date.now() - started < 3_000, 'recording waited on the lock');
      assert.equal((await finished).command, 'ROLLBACK');
      assert.equal(lastActivity(contended.sessionId), contendedOpened);

      // The account inventory reports the recorded activity.
      credentials.replace(active.credential);
      const inventory = await client.GET('/api/v1/auth/sessions');
      assert.equal(
        inventory.response.status,
        200,
        JSON.stringify(inventory.error),
      );
      const row = inventory.data?.items.find(
        (item) => item.id === active.sessionId,
      );
      assert.ok(row);
      assert.equal(
        Date.parse(row.lastRecordedActivityAt),
        Date.parse(advanced),
      );
    } finally {
      try {
        for (const connection of clients) await connection.end();
      } finally {
        await api?.close();
      }
    }
  },
);
