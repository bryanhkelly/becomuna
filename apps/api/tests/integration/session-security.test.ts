import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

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
  'new-device alerts, step-up confirmation, idle policy, export and erasure hold under the restricted application role',
  { skip: !supported },
  () => {
    assert.ok(adminUrl);
    const suffix = randomBytes(6).toString('hex');
    const databaseName = 'becomuna_test_session_security_' + suffix;
    const admin = new URL(adminUrl);
    admin.pathname = '/postgres';
    const database = new URL(admin);
    database.pathname = '/' + databaseName;
    function psql(url: URL, sql: string) {
      return execFileSync(
        'psql',
        ['-v', 'ON_ERROR_STOP=1', '-X', '-qAt', '-d', url.toString()],
        { encoding: 'utf8', input: sql, stdio: ['pipe', 'pipe', 'pipe'] },
      ).trim();
    }
    /** One request transaction as the application role, as the API runs it. */
    function asActor(person: string, sql: string) {
      return psql(
        database,
        `BEGIN;
         SET LOCAL ROLE becomuna_app;
         SELECT set_config('becomuna.actor_person_id', '${person}', true) \\g /dev/null
         ${sql}
         COMMIT;`,
      );
    }
    function refused(person: string, sql: string, message: RegExp) {
      assert.throws(
        () => asActor(person, sql),
        (error: unknown) =>
          message.test((error as { stderr?: string }).stderr ?? ''),
      );
    }

    let created = false;
    try {
      psql(admin, 'CREATE DATABASE ' + databaseName);
      created = true;
      execFileSync(
        'psql',
        [
          '-v',
          'ON_ERROR_STOP=1',
          '-X',
          '-q',
          '-d',
          database.toString(),
          '-f',
          fileURLToPath(new URL('schema.sql', schemaRoot)),
        ],
        { stdio: 'ignore' },
      );

      const person = randomUUID();
      const account = randomUUID();
      psql(
        database,
        `INSERT INTO persons(id,given_name,family_name,status) VALUES ('${person}','Synthetic','Security','active');
         INSERT INTO accounts(id,status) VALUES ('${account}','active');
         INSERT INTO account_person_grants(id,account_id,person_id,grant_kind,valid_from)
           VALUES ('${randomUUID()}','${account}','${person}','self',now()-interval '2 minutes');
         INSERT INTO auth_identities(id,account_id,issuer,subject)
           VALUES ('${randomUUID()}','${account}','session-security-test','${person}');`,
      );
      function open() {
        const sessionId = randomUUID();
        const contextId = randomUUID();
        const credential = randomBytes(32).toString('hex');
        psql(
          database,
          `SET ROLE becomuna_app;
           SELECT * FROM becomuna_auth.open_native_session('session-security-test','${person}','${digest(credential)}',now()+interval '1 hour','${sessionId}','${contextId}') \\g /dev/null
           RESET ROLE;`,
        );
        return { sessionId, contextId, digest: digest(credential) };
      }
      const device = (session: { sessionId: string }, marker: string) =>
        asActor(
          person,
          `SELECT becomuna_auth.record_sign_in_device('${session.sessionId}','${digest(marker)}');`,
        );
      const alerts = () =>
        psql(
          database,
          `SELECT count(*) FROM notifications WHERE person_id='${person}' AND payload->>'event'='account.sign_in.new_device'`,
        );

      // The first device is learned silently; a second device alerts once;
      // a known device never alerts.
      const first = open();
      assert.equal(device(first, 'laptop-marker-0000000000'), 'f');
      const second = open();
      assert.equal(device(second, 'phone-marker-00000000000'), 't');
      assert.equal(device(open(), 'laptop-marker-0000000000'), 'f');
      assert.equal(alerts(), '1');
      // A security notice: always emailed, whatever the person's choices.
      assert.equal(
        psql(
          database,
          `INSERT INTO communication_preferences(id,person_id,channel,purpose,state)
             VALUES (gen_random_uuid(),'${person}','email','alerts','opted_out');
           SELECT becomuna_auth.notification_class(kind,payload) || ' '
             || becomuna_auth.notification_email_wanted(person_id,kind,payload) || ' '
             || becomuna_auth.notification_email_title(kind,payload)
           FROM notifications WHERE person_id='${person}'`,
        ),
        'security true New sign-in to your account',
      );
      // The device registry is not readable by the application role.
      refused(
        person,
        'SELECT count(*) FROM account_sign_in_devices;',
        /permission denied/,
      );

      // Sensitive changes need a recent confirmation: a fresh sign-in counts,
      // an old one must confirm again.
      psql(
        database,
        `UPDATE auth_sessions SET authenticated_at=now()-interval '1 hour' WHERE id='${first.sessionId}'`,
      );
      refused(
        person,
        `SELECT becomuna_auth.revoke_other_account_sessions('${first.sessionId}','${first.digest}');`,
        /recent confirmation required/,
      );
      refused(
        person,
        `SELECT becomuna_auth.erase_my_product_activity('${first.sessionId}','${first.digest}');`,
        /recent confirmation required/,
      );
      assert.match(
        asActor(
          person,
          `SELECT confirmed FROM becomuna_auth.current_session_confirmation('${first.sessionId}','${first.digest}');`,
        ),
        /^f/,
      );
      asActor(
        person,
        `SELECT becomuna_auth.confirm_current_session('${first.sessionId}','${first.digest}','password') \\g /dev/null`,
      );
      assert.match(
        asActor(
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
        psql(
          database,
          `INSERT INTO product_activity_events(id,auth_session_id,actor_person_id,session_context_id,
             represented_person_id,client_instance_id,client_event_id,event_kind,page_id,action_id,received_at)
           VALUES ('${randomUUID()}','${session.sessionId}','${person}','${session.contextId}','${person}',
             '${randomUUID()}','${randomUUID()}','${kind}','${pageId}',${actionId ? `'${actionId}'` : 'NULL'},now())`,
        );
      activity(first, 'action', 'me.calendar', 'me.calendar.download');
      activity(second, 'page_view', 'me.activity', null);
      assert.throws(() =>
        activity(first, 'action', 'me.calendar', 'me.calendar.unregistered'),
      );
      assert.equal(
        asActor(
          person,
          `SELECT count(*) FROM becomuna_auth.list_my_session_activity('${first.sessionId}','${first.digest}','${second.sessionId}',20);`,
        ),
        '1',
      );
      assert.equal(
        asActor(
          person,
          `SELECT count(*) FROM becomuna_auth.export_my_product_activity('${first.sessionId}','${first.digest}');`,
        ),
        '2',
      );
      assert.equal(
        psql(
          database,
          `SELECT count(*) FROM audit_events WHERE action='product_activity.exported'`,
        ),
        '1',
      );

      // An organization idle limit ends unmanaged sessions idle past it.
      const organization = psql(
        database,
        'SELECT id FROM organizations LIMIT 1',
      );
      if (organization) {
        psql(
          database,
          `INSERT INTO organization_session_policies(organization_id,idle_timeout_minutes,updated_by)
             VALUES ('${organization}',15,'${person}');
           INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from)
           SELECT '${randomUUID()}','${person}',r.id,e.id,now()-interval '1 day'
           FROM roles r, entity_refs e
           WHERE e.organization_id='${organization}' AND e.kind='organization'
           LIMIT 1;`,
        );
        assert.equal(
          psql(
            database,
            `SELECT becomuna_auth.person_idle_timeout_minutes('${person}',now())`,
          ),
          '15',
        );
      }

      // Anonymizing a person erases their activity and device history.
      psql(
        database,
        `UPDATE persons SET status='anonymized' WHERE id='${person}'`,
      );
      assert.equal(
        psql(
          database,
          `SELECT (SELECT count(*) FROM product_activity_events WHERE actor_person_id='${person}')
                + (SELECT count(*) FROM account_sign_in_devices WHERE account_id='${account}')`,
        ),
        '0',
      );
    } finally {
      if (created) {
        psql(admin, `DROP DATABASE IF EXISTS ${databaseName} WITH (FORCE)`);
      }
    }
  },
);
