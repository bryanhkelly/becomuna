import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import test from 'node:test';
import pg from 'pg';
import {
  disposableRun,
  resetDisposableDatabase,
} from './support/disposable-api.js';

const DATABASE = 'becomuna_test_session_security';
const digest = (value: string) =>
  createHash('sha256').update(value).digest('hex');

/** Renders rows as psql's unaligned output does: booleans as t and f. */
function unaligned(rows: Record<string, unknown>[]): string {
  return rows
    .map((row) =>
      Object.values(row)
        .map((value) =>
          typeof value === 'boolean' ? (value ? 't' : 'f') : String(value),
        )
        .join('|'),
    )
    .join('\n');
}

void test(
  'new-device alerts, step-up confirmation, idle policy, export and erasure hold under the restricted application role',
  disposableRun,
  async () => {
    const database = resetDisposableDatabase(DATABASE);
    /** The restricted runtime login, as the API connects. */
    const runtime = new pg.Client({ connectionString: database.runtimeUrl });
    await runtime.connect();
    /** One request transaction as the application role, as the API runs it. */
    async function asActor(person: string, sql: string) {
      await runtime.query('BEGIN');
      try {
        await runtime.query('SET LOCAL ROLE becomuna_app');
        await runtime.query(
          "SELECT set_config('becomuna.actor_person_id', $1, true)",
          [person],
        );
        const result = await runtime.query(sql);
        await runtime.query('COMMIT');
        return unaligned(result.rows as Record<string, unknown>[]);
      } catch (error) {
        await runtime.query('ROLLBACK');
        throw error;
      }
    }
    async function refused(person: string, sql: string, message: RegExp) {
      await assert.rejects(asActor(person, sql), (error: unknown) =>
        message.test((error as Error).message),
      );
    }

    try {
      const person = randomUUID();
      const account = randomUUID();
      // Prerequisites for the database functions under test: a person whose
      // account signs in through a synthetic issuer.
      database.admin(
        `INSERT INTO persons(id,given_name,family_name,status) VALUES ('${person}','Synthetic','Security','active');
         INSERT INTO accounts(id,status) VALUES ('${account}','active');
         INSERT INTO account_person_grants(id,account_id,person_id,grant_kind,valid_from)
           VALUES ('${randomUUID()}','${account}','${person}','self',now()-interval '2 minutes');
         INSERT INTO auth_identities(id,account_id,issuer,subject)
           VALUES ('${randomUUID()}','${account}','session-security-test','${person}');`,
      );
      async function open() {
        const sessionId = randomUUID();
        const contextId = randomUUID();
        const credential = randomBytes(32).toString('hex');
        await runtime.query('BEGIN');
        try {
          await runtime.query('SET LOCAL ROLE becomuna_app');
          await runtime.query(
            `SELECT * FROM becomuna_auth.open_native_session('session-security-test','${person}','${digest(credential)}',now()+interval '1 hour','${sessionId}','${contextId}')`,
          );
          await runtime.query('COMMIT');
        } catch (error) {
          await runtime.query('ROLLBACK');
          throw error;
        }
        return { sessionId, contextId, digest: digest(credential) };
      }
      const device = (session: { sessionId: string }, marker: string) =>
        asActor(
          person,
          `SELECT becomuna_auth.record_sign_in_device('${session.sessionId}','${digest(marker)}');`,
        );
      const alerts = () =>
        database.read(
          `SELECT count(*) FROM notifications WHERE person_id='${person}' AND payload->>'event'='account.sign_in.new_device'`,
        );

      // The first device is learned silently; a second device alerts once;
      // a known device never alerts.
      const first = await open();
      assert.equal(await device(first, 'laptop-marker-0000000000'), 'f');
      const second = await open();
      assert.equal(await device(second, 'phone-marker-00000000000'), 't');
      assert.equal(await device(await open(), 'laptop-marker-0000000000'), 'f');
      assert.equal(alerts(), '1');
      // A security notice: always emailed, whatever the person's choices.
      database.admin(
        `INSERT INTO communication_preferences(id,person_id,channel,purpose,state)
           VALUES (gen_random_uuid(),'${person}','email','alerts','opted_out')`,
      );
      assert.equal(
        database.read(
          `SELECT becomuna_auth.notification_class(kind,payload) || ' '
             || becomuna_auth.notification_email_wanted(person_id,kind,payload) || ' '
             || becomuna_auth.notification_email_title(kind,payload)
           FROM notifications WHERE person_id='${person}'`,
        ),
        'security true New sign-in to your account',
      );
      // The device registry is not readable by the application role.
      await refused(
        person,
        'SELECT count(*) FROM account_sign_in_devices;',
        /permission denied/,
      );

      // Sensitive changes need a recent confirmation: a fresh sign-in counts,
      // an old one must confirm again.
      database.admin(
        `UPDATE auth_sessions SET authenticated_at=now()-interval '1 hour' WHERE id='${first.sessionId}'`,
      );
      await refused(
        person,
        `SELECT becomuna_auth.revoke_other_account_sessions('${first.sessionId}','${first.digest}');`,
        /recent confirmation required/,
      );
      await refused(
        person,
        `SELECT becomuna_auth.erase_my_product_activity('${first.sessionId}','${first.digest}');`,
        /recent confirmation required/,
      );
      assert.match(
        await asActor(
          person,
          `SELECT confirmed FROM becomuna_auth.current_session_confirmation('${first.sessionId}','${first.digest}');`,
        ),
        /^f/,
      );
      await asActor(
        person,
        `SELECT becomuna_auth.confirm_current_session('${first.sessionId}','${first.digest}','password')`,
      );
      assert.match(
        await asActor(
          person,
          `SELECT confirmed FROM becomuna_auth.current_session_confirmation('${first.sessionId}','${first.digest}');`,
        ),
        /^t/,
      );

      // Only registered identifiers are stored, and they read back per
      // session and in the export.
      const activity = (
        session: { sessionId: string; contextId: string },
        kind: 'page_view' | 'action',
        pageId: string,
        actionId: string | null,
      ) =>
        database.admin(
          `INSERT INTO product_activity_events(id,auth_session_id,actor_person_id,session_context_id,
             represented_person_id,client_instance_id,client_event_id,event_kind,page_id,action_id,received_at)
           VALUES ('${randomUUID()}','${session.sessionId}','${person}','${session.contextId}','${person}',
             '${randomUUID()}','${randomUUID()}','${kind}','${pageId}',${actionId ? `'${actionId}'` : 'NULL'},now())`,
        );
      activity(first, 'action', 'me.activity', 'me.activity.export');
      activity(second, 'page_view', 'me.activity', null);
      assert.throws(() =>
        activity(first, 'action', 'me.activity', 'me.activity.unregistered'),
      );
      assert.equal(
        await asActor(
          person,
          `SELECT count(*) FROM becomuna_auth.list_my_session_activity('${first.sessionId}','${first.digest}','${second.sessionId}',20);`,
        ),
        '1',
      );
      assert.equal(
        await asActor(
          person,
          `SELECT count(*) FROM becomuna_auth.export_my_product_activity('${first.sessionId}','${first.digest}');`,
        ),
        '2',
      );
      assert.equal(
        database.read(
          `SELECT count(*) FROM audit_events WHERE action='product_activity.exported'`,
        ),
        '1',
      );

      // An organization idle limit ends unmanaged sessions idle past it.
      const organization = database.read(
        'SELECT id FROM organizations LIMIT 1',
      );
      if (organization) {
        database.admin(
          `INSERT INTO organization_session_policies(organization_id,idle_timeout_minutes,updated_by)
             VALUES ('${organization}',15,'${person}');
           INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from)
           SELECT '${randomUUID()}','${person}',r.id,e.id,now()-interval '1 day'
           FROM roles r, entity_refs e
           WHERE e.organization_id='${organization}' AND e.kind='organization'
           LIMIT 1;`,
        );
        assert.equal(
          database.read(
            `SELECT becomuna_auth.person_idle_timeout_minutes('${person}',now())`,
          ),
          '15',
        );
      }

      // Anonymizing a person erases their activity and device history.
      database.admin(
        `UPDATE persons SET status='anonymized' WHERE id='${person}'`,
      );
      assert.equal(
        database.read(
          `SELECT (SELECT count(*) FROM product_activity_events WHERE actor_person_id='${person}')
                + (SELECT count(*) FROM account_sign_in_devices WHERE account_id='${account}')`,
        ),
        '0',
      );
    } finally {
      await runtime.end();
    }
  },
);
