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
  'devices, unrecognized sign-in reports, organization security events and workspace activity hold under the restricted application role',
  { skip: !supported },
  () => {
    assert.ok(adminUrl);
    const suffix = randomBytes(6).toString('hex');
    const databaseName = 'becomuna_test_account_devices_' + suffix;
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

      function person(given: string) {
        const id = randomUUID();
        const account = randomUUID();
        psql(
          database,
          `INSERT INTO persons(id,given_name,family_name,status) VALUES ('${id}','${given}','Synthetic','active');
           INSERT INTO accounts(id,status) VALUES ('${account}','active');
           INSERT INTO account_person_grants(id,account_id,person_id,grant_kind,valid_from)
             VALUES ('${randomUUID()}','${account}','${id}','self',now()-interval '2 minutes');
           INSERT INTO auth_identities(id,account_id,issuer,subject)
             VALUES ('${randomUUID()}','${account}','account-devices-test','${id}');`,
        );
        return id;
      }
      function open(personId: string, marker?: string) {
        const sessionId = randomUUID();
        const contextId = randomUUID();
        const credential = randomBytes(32).toString('hex');
        psql(
          database,
          `SET ROLE becomuna_app;
           SELECT * FROM becomuna_auth.open_native_session('account-devices-test','${personId}','${digest(credential)}',now()+interval '1 hour','${sessionId}','${contextId}') \\g /dev/null
           RESET ROLE;`,
        );
        if (marker) {
          asActor(
            personId,
            `SELECT becomuna_auth.record_sign_in_device('${sessionId}','${digest(marker)}') \\g /dev/null`,
          );
        }
        return { sessionId, contextId, digest: digest(credential) };
      }
      const call = (
        personId: string,
        session: { sessionId: string; digest: string },
        fn: string,
        ...args: string[]
      ) =>
        asActor(
          personId,
          `SELECT becomuna_auth.${fn}('${session.sessionId}','${session.digest}'${args.map((a) => (a === 'NULL' ? ',NULL' : `,'${a}'`)).join('')});`,
        );
      const active = (sessionId: string) =>
        psql(
          database,
          `SELECT revoked_at IS NULL FROM auth_sessions WHERE id='${sessionId}'`,
        );

      const member = person('Member');
      const administrator = person('Administrator');
      const outsider = person('Outsider');

      // The member signs in on a laptop (learned silently), then twice on a
      // phone: the first phone sign-in alerts, the second is known.
      const laptop = open(member, 'laptop-marker-000000000000');
      const phone = open(member, 'phone-marker-0000000000000');
      const phoneAgain = open(member, 'phone-marker-0000000000000');
      const devices = () =>
        asActor(
          member,
          `SELECT coalesce(label,'-') || ' ' || current_device || ' ' || active_sessions
           FROM becomuna_auth.list_my_sign_in_devices('${laptop.sessionId}','${laptop.digest}')
           ORDER BY current_device DESC;`,
        ).split('\n');
      assert.deepEqual(devices(), ['- true 1', '- false 2']);

      // A device is named by its owner, never by anyone else.
      const laptopDevice = psql(
        database,
        `SELECT device_id FROM auth_session_devices WHERE session_id='${laptop.sessionId}'`,
      );
      call(
        member,
        laptop,
        'rename_my_sign_in_device',
        laptopDevice,
        ' Work laptop ',
      );
      assert.deepEqual(devices(), ['Work laptop true 1', '- false 2']);
      const outsiderSession = open(outsider, 'outsider-marker-0000000000');
      refused(
        outsider,
        `SELECT becomuna_auth.rename_my_sign_in_device('${outsiderSession.sessionId}','${outsiderSession.digest}','${laptopDevice}','Mine');`,
        /device not found/,
      );
      // The link table is not readable by the application role.
      refused(
        member,
        'SELECT count(*) FROM auth_session_devices;',
        /permission denied/,
      );

      // "This wasn't me" needs a recent confirmation, refuses the calling
      // sign-in and a sign-in on the calling device, and refuses another
      // person's sign-in.
      psql(
        database,
        `UPDATE auth_sessions SET authenticated_at=now()-interval '1 hour' WHERE id='${laptop.sessionId}'`,
      );
      refused(
        member,
        `SELECT becomuna_auth.report_unrecognized_sign_in('${laptop.sessionId}','${laptop.digest}','${phone.sessionId}');`,
        /recent confirmation required/,
      );
      call(member, laptop, 'confirm_current_session', 'password');
      refused(
        member,
        `SELECT becomuna_auth.report_unrecognized_sign_in('${laptop.sessionId}','${laptop.digest}','${laptop.sessionId}');`,
        /current sign-in cannot be reported/,
      );
      const laptopAgain = open(member, 'laptop-marker-000000000000');
      refused(
        member,
        `SELECT becomuna_auth.report_unrecognized_sign_in('${laptop.sessionId}','${laptop.digest}','${laptopAgain.sessionId}');`,
        /on this device/,
      );
      refused(
        member,
        `SELECT becomuna_auth.report_unrecognized_sign_in('${laptop.sessionId}','${laptop.digest}','${outsiderSession.sessionId}');`,
        /session not found/,
      );

      // Reporting the phone sign-in signs out both phone sessions, forgets
      // the phone and marks its alert read; the laptop stays signed in.
      assert.equal(
        call(member, laptop, 'report_unrecognized_sign_in', phone.sessionId),
        '2',
      );
      assert.equal(active(phone.sessionId), 'f');
      assert.equal(active(phoneAgain.sessionId), 'f');
      assert.equal(active(laptop.sessionId), 't');
      assert.equal(active(outsiderSession.sessionId), 't');
      assert.deepEqual(devices(), ['Work laptop true 2']);
      assert.equal(
        psql(
          database,
          `SELECT state FROM notifications WHERE id=md5('sign-in-alert:${phone.sessionId}')::uuid`,
        ),
        'read',
      );
      // The forgotten phone alerts again on its next sign-in.
      open(member, 'phone-marker-0000000000000');
      assert.equal(
        psql(
          database,
          `SELECT count(*) FROM notifications WHERE person_id='${member}' AND payload->>'event'='account.sign_in.new_device'`,
        ),
        '2',
      );

      // Forgetting a device signs it out; the calling device cannot be
      // forgotten.
      refused(
        member,
        `SELECT becomuna_auth.forget_my_sign_in_device('${laptop.sessionId}','${laptop.digest}','${laptopDevice}');`,
        /current device/,
      );
      const tablet = open(member, 'tablet-marker-000000000000');
      const tabletDevice = psql(
        database,
        `SELECT device_id FROM auth_session_devices WHERE session_id='${tablet.sessionId}'`,
      );
      assert.equal(
        call(member, laptop, 'forget_my_sign_in_device', tabletDevice),
        '1',
      );
      assert.equal(active(tablet.sessionId), 'f');

      // Organization security events: the administrator manages the member
      // through the organization; the outsider manages nothing.
      const organization = randomUUID();
      const scope = randomUUID();
      psql(
        database,
        `INSERT INTO organizations(id,name,status) VALUES ('${organization}','Synthetic Security School','active');
         INSERT INTO entity_refs(id,organization_id,kind) VALUES ('${scope}','${organization}','organization');
         SELECT becomuna_auth.ensure_role_permission(becomuna_auth.ensure_role('test_security_admin','Security administrator'),'manage_organization');
         SELECT becomuna_auth.ensure_role('test_security_member','Member') \\g /dev/null
         INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from)
           SELECT gen_random_uuid(),'${administrator}',id,'${scope}',now()-interval '1 day' FROM roles WHERE code='test_security_admin';
         INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from)
           SELECT gen_random_uuid(),'${member}',id,'${scope}',now()-interval '1 day' FROM roles WHERE code='test_security_member';`,
      );
      const desk = open(administrator, 'admin-marker-0000000000000');
      assert.equal(
        call(
          administrator,
          desk,
          'sign_out_organization_person',
          organization,
          member,
        ),
        '3',
      );
      const events = (limit: number, before = 'NULL') =>
        asActor(
          administrator,
          `SELECT id || ' ' || action || ' ' || coalesce(subject_name,'-') || ' ' || coalesce(revoked_count::text,'-')
           FROM becomuna_auth.list_organization_security_events('${desk.sessionId}','${desk.digest}','${organization}',${before === 'NULL' ? 'NULL' : `'${before}'`},${limit});`,
        )
          .split('\n')
          .filter(Boolean);
      const all = events(50).map((row) => row.slice(37));
      assert.deepEqual(all, [
        'organization.person.signed_out Member Synthetic 3',
        'account.sign_in_device.forgotten Member Synthetic 1',
        'account.sign_in.new_device Member Synthetic -',
        'account.sign_in.new_device Member Synthetic -',
        'account.sign_in.reported_unrecognized Member Synthetic 2',
        'account.sign_in.new_device Member Synthetic -',
      ]);
      // The outsider's own events never appear, and pages continue by cursor.
      const firstPage = events(2);
      assert.equal(firstPage.length, 2);
      const rest = events(50, firstPage[1]!.slice(0, 36));
      assert.deepEqual(
        [...firstPage, ...rest].map((row) => row.slice(37)),
        all,
      );
      refused(
        outsider,
        `SELECT * FROM becomuna_auth.list_organization_security_events('${outsiderSession.sessionId}','${outsiderSession.digest}','${organization}',NULL,10);`,
        /organization access denied/,
      );

      // Workspace pages are registered page views; restricted surfaces and
      // workspace actions are not.
      const view = (pageId: string, kind = 'page_view', action = 'NULL') =>
        psql(
          database,
          `INSERT INTO product_activity_events(id,auth_session_id,actor_person_id,session_context_id,
             represented_person_id,client_instance_id,client_event_id,event_kind,page_id,action_id,received_at)
           VALUES ('${randomUUID()}','${laptop.sessionId}','${member}','${laptop.contextId}','${member}',
             '${randomUUID()}','${randomUUID()}','${kind}','${pageId}',${action},now())`,
        );
      view('teaching');
      view('organizations.by-organization-id.people');
      assert.throws(() => view('restricted.surface'));
      assert.throws(() => view('teaching', 'action', "'teaching.export'"));

      // Anonymizing a person removes their devices and the session links.
      psql(
        database,
        `UPDATE persons SET status='anonymized' WHERE id='${member}'`,
      );
      assert.equal(
        psql(
          database,
          `SELECT count(*) FROM auth_session_devices l JOIN auth_sessions s ON s.id=l.session_id
           WHERE s.actor_person_id='${member}'`,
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
