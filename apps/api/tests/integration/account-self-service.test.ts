import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { createBecomunaClient } from '../../../../packages/sdk/src/index.js';
import type { paths } from '../../../../packages/sdk/src/generated/schema.js';
import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config.js';
import { hashAccessCode } from '../../src/foundation/native-access.js';

const adminUrl = process.env['BECOMUNA_ADMIN_URL'];
const supported = Boolean(
  adminUrl &&
  process.env['BECOMUNA_DISPOSABLE'] === '1' &&
  ['localhost', '127.0.0.1', '[::1]'].includes(new URL(adminUrl).hostname),
);
const schema = fileURLToPath(
  new URL('../../../../packages/database/schema/schema.sql', import.meta.url),
);
/** The documented 401 body of createAuthSession. */
type SignInRefusal =
  paths['/api/v1/auth/sessions']['post']['responses'][401]['content']['application/json'];
const RUNTIME_PASSWORD = 'account-self-service-test';

void test(
  'account self-service: personal information, email change, password, two-step sign-in, preferences, data export and closure for the own account only',
  { skip: !supported },
  async () => {
    assert.ok(adminUrl);
    const databaseName =
      'becomuna_test_account_self_' + randomBytes(6).toString('hex');
    const admin = new URL(adminUrl);
    admin.pathname = '/postgres';
    const database = new URL(admin);
    database.pathname = '/' + databaseName;
    const psql = (url: URL, sql: string) =>
      execFileSync(
        'psql',
        ['-v', 'ON_ERROR_STOP=1', '-X', '-qAt', '-d', url.toString()],
        { encoding: 'utf8', input: sql, stdio: ['pipe', 'pipe', 'pipe'] },
      ).trim();
    const db = (sql: string) => psql(database, sql);

    psql(admin, 'CREATE DATABASE ' + databaseName);
    let app: Awaited<ReturnType<typeof createApp>> | undefined;
    try {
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
          schema,
        ],
        { stdio: 'ignore' },
      );
      db(
        `DO $$ BEGIN
           CREATE ROLE becomuna_api_runtime LOGIN PASSWORD '${RUNTIME_PASSWORD}'
             NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT;
         EXCEPTION WHEN duplicate_object THEN
           ALTER ROLE becomuna_api_runtime PASSWORD '${RUNTIME_PASSWORD}';
         END $$;
         GRANT becomuna_app TO becomuna_api_runtime;
         GRANT CONNECT ON DATABASE ${databaseName} TO becomuna_api_runtime;`,
      );
      const runtime = new URL(database);
      runtime.username = 'becomuna_api_runtime';
      runtime.password = RUNTIME_PASSWORD;

      // Synthetic native accounts: person, account, self grant, verified
      // email, password and native identity, as invitation acceptance makes.
      async function person(given: string, email: string, password: string) {
        const id = randomUUID();
        const account = randomUUID();
        const hash = await hashAccessCode(password);
        db(
          `INSERT INTO persons(id,given_name,family_name,status) VALUES ('${id}','${given}','Synthetic','active');
           INSERT INTO accounts(id,status) VALUES ('${account}','active');
           INSERT INTO account_person_grants(id,account_id,person_id,grant_kind,valid_from)
             VALUES ('${randomUUID()}','${account}','${id}','self',now()-interval '2 minutes');
           INSERT INTO person_contacts(id,person_id,kind,value,verified_at)
             VALUES ('${randomUUID()}','${id}','email','${email}',now());
           INSERT INTO native_access_credentials(id,account_id,email,credential_hash,expires_at)
             VALUES ('${randomUUID()}','${account}','${email}','${hash}',now()+interval '365 days');
           INSERT INTO auth_identities(id,account_id,issuer,subject)
             VALUES ('${randomUUID()}','${account}','urn:becomuna:native','${email}');`,
        );
        return { id, account };
      }

      const mailbox = new Map<string, string>();
      const sent: Array<{ to: string; subject: string; deliveryId: string }> =
        [];
      app = await createApp(
        loadConfig({
          NODE_ENV: 'test',
          HOST: '127.0.0.1',
          PORT: '3000',
          LOG_LEVEL: 'fatal',
          DATABASE_URL: runtime.toString(),
          DATABASE_NAME: databaseName,
          DB_POOL_MAX: '2',
        }),
        {
          accountEmail: {
            from: 'access@example.test',
            key: randomUUID(),
            provider: {
              send(message) {
                const code = message.text.match(/\b[0-9]{8}\b/)?.[0];
                if (code) mailbox.set(message.deliveryId, code);
                sent.push({
                  to: message.to,
                  subject: message.subject,
                  deliveryId: message.deliveryId,
                });
                return Promise.resolve({ state: 'accepted' });
              },
            },
          },
        },
      );
      await app.listen({ host: '127.0.0.1', port: 0 });
      const bound = app.server.address();
      assert.ok(bound && typeof bound !== 'string');
      const baseUrl = `http://127.0.0.1:${bound.port}`;
      const as = (token = '') =>
        createBecomunaClient({
          baseUrl,
          accessToken: () => token || undefined,
        });
      const anonymous = as();
      // Codes are delivered without waiting on the provider; let them land.
      const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

      const ADA_PASSWORD = 'Ada-Original-2026!';
      const ada = await person('Ada', 'ada@example.test', ADA_PASSWORD);
      const bob = await person('Bob', 'bob@example.test', 'Bob-Original-2026!');

      async function signIn(email: string, accessCode: string) {
        const result = await anonymous.POST('/api/v1/auth/sessions', {
          body: { email, accessCode },
        });
        return result;
      }
      async function session(email: string, accessCode: string) {
        const result = await signIn(email, accessCode);
        assert.equal(result.response.status, 201);
        const data = result.data as { credential?: string; sessionId: string };
        assert.ok(data.credential);
        return { token: data.credential, sessionId: data.sessionId };
      }
      /** Moves a session's sign-in back so it no longer counts as recent. */
      function stale(sessionId: string) {
        db(
          `UPDATE auth_sessions SET authenticated_at=now()-interval '20 minutes',
             last_activity_at=greatest(last_activity_at, now()-interval '20 minutes')
           WHERE id='${sessionId}';
           DELETE FROM auth_session_confirmations WHERE session_id='${sessionId}';`,
        );
      }
      async function confirm(token: string, accessCode: string) {
        const confirmed = await as(token).POST(
          '/api/v1/auth/sessions/current/confirmation',
          { body: { accessCode } },
        );
        assert.equal(confirmed.response.status, 200);
      }
      const audits = (personId: string, action: string) =>
        db(
          `SELECT count(*) FROM audit_events WHERE actor_id='${personId}' AND action='${action}'`,
        );

      let adaSession = await session('ada@example.test', ADA_PASSWORD);
      let me = as(adaSession.token);

      // ---------------------------------------------------------------
      // Unauthenticated and delegated callers are refused.
      // ---------------------------------------------------------------
      assert.equal(
        (await anonymous.GET('/api/v1/me/personal-information')).response
          .status,
        401,
      );
      const delegatedGrant = randomUUID();
      db(
        `INSERT INTO account_person_grants(id,account_id,person_id,grant_kind,purpose,valid_from,valid_to)
         VALUES ('${delegatedGrant}','${ada.account}','${bob.id}','delegated_representation','self-service test',now()-interval '1 minute',now()+interval '30 minutes');`,
      );
      const delegating = await session('ada@example.test', ADA_PASSWORD);
      const selected = await as(delegating.token).POST('/api/v1/auth/context', {
        body: { grantId: delegatedGrant },
      });
      assert.equal(selected.response.status, 200);
      const delegated = as(
        (selected.data as { credential?: string }).credential ?? '',
      );
      for (const attempt of [
        delegated.GET('/api/v1/me/personal-information'),
        delegated.PUT('/api/v1/me/personal-information', {
          body: { givenName: 'Mallory', familyName: 'Synthetic' },
        }),
        delegated.GET('/api/v1/me/preferences'),
        delegated.PUT('/api/v1/me/preferences', { body: { locale: 'fr-FR' } }),
        delegated.POST('/api/v1/me/email-change', {
          body: { email: 'mallory@example.test' },
        }),
        delegated.POST('/api/v1/me/password', {
          body: {
            currentPassword: ADA_PASSWORD,
            newPassword: 'Delegated-Change-2026!',
          },
        }),
        delegated.GET('/api/v1/me/two-step-verification'),
        delegated.PUT('/api/v1/me/two-step-verification', {
          body: { enabled: true },
        }),
        delegated.GET('/api/v1/me/data-export'),
        delegated.GET('/api/v1/me/account-closure'),
        delegated.POST('/api/v1/me/account-closure'),
        delegated.DELETE('/api/v1/me/account-closure'),
      ]) {
        const { response, error } = await attempt;
        assert.equal(response.status, 403);
        assert.equal((error as { code?: string }).code, 'context_required');
      }
      // Nothing about Ada or Bob changed.
      assert.equal(
        db(
          `SELECT given_name FROM persons WHERE id IN ('${ada.id}','${bob.id}') ORDER BY given_name`,
        ),
        'Ada\nBob',
      );

      // ---------------------------------------------------------------
      // Personal information
      // ---------------------------------------------------------------
      const initial = await me.GET('/api/v1/me/personal-information');
      assert.equal(initial.response.status, 200);
      assert.equal(initial.response.headers.get('cache-control'), 'no-store');
      assert.deepEqual(initial.data, {
        givenName: 'Ada',
        familyName: 'Synthetic',
        preferredName: null,
        phone: null,
        email: 'ada@example.test',
        hasPassword: true,
        pendingEmailChange: null,
      });
      assert.equal(
        (
          await me.PUT('/api/v1/me/personal-information', {
            body: { givenName: ' ', familyName: 'Lovelace' },
          })
        ).response.status,
        400,
      );
      assert.equal(
        (
          await me.PUT('/api/v1/me/personal-information', {
            body: {
              givenName: 'Ada',
              familyName: 'Lovelace',
              phone: 'call me',
            },
          })
        ).response.status,
        400,
      );
      const renamed = await me.PUT('/api/v1/me/personal-information', {
        body: {
          givenName: 'Augusta',
          familyName: 'Lovelace',
          preferredName: 'Ada',
          phone: '+1 (555) 010-2000',
        },
      });
      assert.equal(renamed.response.status, 200);
      assert.equal(renamed.data?.preferredName, 'Ada');
      assert.equal(renamed.data?.phone, '+1 (555) 010-2000');
      assert.equal(
        db(
          `SELECT given_name||'|'||family_name||'|'||preferred_name FROM persons WHERE id='${ada.id}'`,
        ),
        'Augusta|Lovelace|Ada',
      );
      assert.equal(audits(ada.id, 'account.personal_information.changed'), '1');
      const phoneCleared = await me.PUT('/api/v1/me/personal-information', {
        body: { givenName: 'Augusta', familyName: 'Lovelace', phone: null },
      });
      assert.equal(phoneCleared.data?.phone, null);
      assert.equal(phoneCleared.data?.preferredName, null);
      assert.equal(
        db(
          `SELECT count(*) FROM person_contacts WHERE person_id='${ada.id}' AND kind='phone'`,
        ),
        '0',
      );
      // Bob's record is untouched by Ada's changes.
      assert.equal(
        (
          await as(
            (await session('bob@example.test', 'Bob-Original-2026!')).token,
          ).GET('/api/v1/me/personal-information')
        ).data?.givenName,
        'Bob',
      );

      // ---------------------------------------------------------------
      // Preferences
      // ---------------------------------------------------------------
      const defaults = await me.GET('/api/v1/me/preferences');
      assert.equal(defaults.response.status, 200);
      assert.deepEqual(defaults.data, {
        locale: 'en-US',
        timeZone: null,
        dateFormat: 'locale',
        hourCycle: 'locale',
        accessibility: {
          reduceMotion: false,
          largerText: false,
          highContrast: false,
          underlineLinks: false,
        },
        appearance: { theme: 'system', density: 'comfortable' },
        syncAppearance: true,
        stored: false,
        updatedAt: null,
      });
      for (const body of [
        {},
        { timeZone: 'Mars/Olympus' },
        { locale: 'not a locale' },
        { dateFormat: 'julian' },
        { appearance: { theme: 'sepia' } },
      ]) {
        assert.equal(
          (
            await me.PUT('/api/v1/me/preferences', {
              body: body as never,
            })
          ).response.status,
          400,
          JSON.stringify(body),
        );
      }
      const saved = await me.PUT('/api/v1/me/preferences', {
        body: {
          locale: 'fr-ca',
          timeZone: 'America/Chicago',
          dateFormat: 'year-month-day',
          hourCycle: '24',
          accessibility: { reduceMotion: true, underlineLinks: true },
          appearance: { theme: 'dark' },
          syncAppearance: false,
        },
      });
      assert.equal(saved.response.status, 200);
      assert.equal(saved.data?.locale, 'fr-CA');
      assert.equal(saved.data?.stored, true);
      const partial = await me.PUT('/api/v1/me/preferences', {
        body: { appearance: { density: 'compact' } },
      });
      assert.equal(partial.response.status, 200);
      const reread = await me.GET('/api/v1/me/preferences');
      assert.deepEqual(
        { ...reread.data, updatedAt: undefined },
        {
          locale: 'fr-CA',
          timeZone: 'America/Chicago',
          dateFormat: 'year-month-day',
          hourCycle: '24',
          accessibility: {
            reduceMotion: true,
            largerText: false,
            highContrast: false,
            underlineLinks: true,
          },
          appearance: { theme: 'dark', density: 'compact' },
          syncAppearance: false,
          stored: true,
          updatedAt: undefined,
        },
      );
      assert.equal(
        db(
          `SELECT theme||'|'||density||'|'||time_zone FROM account_preferences WHERE person_id='${ada.id}'`,
        ),
        'dark|compact|America/Chicago',
      );
      const zoneCleared = await me.PUT('/api/v1/me/preferences', {
        body: { timeZone: null },
      });
      assert.equal(zoneCleared.data?.timeZone, null);
      assert.equal(zoneCleared.data?.appearance.theme, 'dark');

      // ---------------------------------------------------------------
      // Changing the sign-in email
      // ---------------------------------------------------------------
      stale(adaSession.sessionId);
      const unconfirmed = await me.POST('/api/v1/me/email-change', {
        body: { email: 'ada.new@example.test' },
      });
      assert.equal(unconfirmed.response.status, 403);
      assert.equal(
        (unconfirmed.error as { code?: string }).code,
        'confirmation_required',
      );
      await confirm(adaSession.token, ADA_PASSWORD);
      const taken = await me.POST('/api/v1/me/email-change', {
        body: { email: 'BOB@example.test' },
      });
      assert.equal(taken.response.status, 409);
      assert.equal(
        (
          await me.POST('/api/v1/me/email-change', {
            body: { email: 'ada@example.test' },
          })
        ).response.status,
        409,
      );
      assert.equal(
        (
          await me.POST('/api/v1/me/email-change', {
            body: { email: 'not-an-email' },
          })
        ).response.status,
        400,
      );
      const requested = await me.POST('/api/v1/me/email-change', {
        body: { email: 'Ada.New@Example.test' },
      });
      assert.equal(requested.response.status, 202);
      assert.equal(requested.data?.email, 'ada.new@example.test');
      const changeId = requested.data?.emailChangeId ?? '';
      await settle();
      const codeMessage = sent.find((m) => m.deliveryId === changeId);
      assert.equal(codeMessage?.to, 'ada.new@example.test');
      assert.equal(
        codeMessage?.subject,
        'Confirm your new Becomuna sign-in email',
      );
      assert.equal(
        (await me.GET('/api/v1/me/personal-information')).data
          ?.pendingEmailChange?.email,
        'ada.new@example.test',
      );
      const wrongCode =
        (mailbox.get(changeId) ?? '') === '00000000' ? '11111111' : '00000000';
      assert.equal(
        (
          await me.POST('/api/v1/me/email-change/confirmation', {
            body: { emailChangeId: changeId, code: wrongCode },
          })
        ).response.status,
        400,
      );
      assert.equal(
        db(
          `SELECT failed_attempts FROM account_email_changes WHERE id='${changeId}'`,
        ),
        '1',
      );
      const changed = await me.POST('/api/v1/me/email-change/confirmation', {
        body: { emailChangeId: changeId, code: mailbox.get(changeId) ?? '' },
      });
      assert.equal(changed.response.status, 200);
      assert.equal(changed.data?.email, 'ada.new@example.test');
      assert.equal(changed.data?.pendingEmailChange, null);
      await settle();
      assert.ok(
        sent.some(
          (m) =>
            m.to === 'ada@example.test' &&
            m.subject === 'Your Becomuna sign-in email was changed',
        ),
      );
      // The code is single use.
      assert.equal(
        (
          await me.POST('/api/v1/me/email-change/confirmation', {
            body: {
              emailChangeId: changeId,
              code: mailbox.get(changeId) ?? '',
            },
          })
        ).response.status,
        400,
      );
      assert.equal(
        db(
          `SELECT c.email||'|'||i.subject FROM native_access_credentials c
             JOIN auth_identities i ON i.account_id=c.account_id AND i.issuer='urn:becomuna:native'
           WHERE c.account_id='${ada.account}'`,
        ),
        'ada.new@example.test|ada.new@example.test',
      );
      assert.equal(
        db(
          `SELECT value||':'||(verified_at IS NOT NULL) FROM person_contacts
           WHERE person_id='${ada.id}' AND kind='email' ORDER BY verified_at IS NULL, value`,
        ),
        'ada.new@example.test:true\nada@example.test:false',
      );
      assert.equal(audits(ada.id, 'account.email.changed'), '1');
      assert.equal(
        (await signIn('ada@example.test', ADA_PASSWORD)).response.status,
        401,
      );
      adaSession = await session('ada.new@example.test', ADA_PASSWORD);
      me = as(adaSession.token);

      // ---------------------------------------------------------------
      // Changing the password
      // ---------------------------------------------------------------
      const other = await session('ada.new@example.test', ADA_PASSWORD);
      assert.equal(
        (
          await me.POST('/api/v1/me/password', {
            body: {
              currentPassword: 'Wrong-Password-2026',
              newPassword: 'Ada-Second-2026!',
            },
          })
        ).response.status,
        400,
      );
      assert.equal(
        (
          await me.POST('/api/v1/me/password', {
            body: { currentPassword: ADA_PASSWORD, newPassword: 'short' },
          })
        ).response.status,
        400,
      );
      assert.equal(
        (
          await me.POST('/api/v1/me/password', {
            body: { currentPassword: ADA_PASSWORD, newPassword: ADA_PASSWORD },
          })
        ).response.status,
        400,
      );
      assert.equal(
        (
          await me.POST('/api/v1/me/password', {
            body: { newPassword: 'Ada-Second-2026!' },
          })
        ).response.status,
        400,
      );
      const NEW_PASSWORD = 'Ada-Second-2026!';
      const passwordChanged = await me.POST('/api/v1/me/password', {
        body: { currentPassword: ADA_PASSWORD, newPassword: NEW_PASSWORD },
      });
      assert.equal(passwordChanged.response.status, 200);
      assert.equal(passwordChanged.data?.changed, true);
      assert.ok((passwordChanged.data?.signedOutSessions ?? 0) >= 1);
      // The other session is signed out; this one continues.
      assert.equal(
        (await as(other.token).GET('/api/v1/me/preferences')).response.status,
        401,
      );
      assert.equal(
        (await me.GET('/api/v1/me/preferences')).response.status,
        200,
      );
      assert.equal(
        (await signIn('ada.new@example.test', ADA_PASSWORD)).response.status,
        401,
      );
      await settle();
      assert.ok(
        sent.some(
          (m) =>
            m.to === 'ada.new@example.test' &&
            m.subject === 'Your Becomuna password was changed',
        ),
      );
      assert.equal(audits(ada.id, 'account.password.changed'), '1');
      // Keeping other sessions signed in is the caller's choice.
      const kept = await session('ada.new@example.test', NEW_PASSWORD);
      const THIRD_PASSWORD = 'Ada-Third-2026!!';
      const keptChange = await me.POST('/api/v1/me/password', {
        body: {
          currentPassword: NEW_PASSWORD,
          newPassword: THIRD_PASSWORD,
          signOutOtherSessions: false,
        },
      });
      assert.equal(keptChange.response.status, 200);
      assert.equal(keptChange.data?.signedOutSessions, 0);
      assert.equal(
        (await as(kept.token).GET('/api/v1/me/preferences')).response.status,
        200,
      );

      // ---------------------------------------------------------------
      // Two-step verification
      // ---------------------------------------------------------------
      const off = await me.GET('/api/v1/me/two-step-verification');
      assert.deepEqual(off.data, {
        enabled: false,
        method: 'email_otp',
        enabledAt: null,
        available: true,
        destination: 'a••@example.test',
      });
      stale(adaSession.sessionId);
      const notConfirmed = await me.PUT('/api/v1/me/two-step-verification', {
        body: { enabled: true },
      });
      assert.equal(notConfirmed.response.status, 403);
      assert.equal(
        (notConfirmed.error as { code?: string }).code,
        'confirmation_required',
      );
      await confirm(adaSession.token, THIRD_PASSWORD);
      const on = await me.PUT('/api/v1/me/two-step-verification', {
        body: { enabled: true },
      });
      assert.equal(on.response.status, 200);
      assert.equal(on.data?.enabled, true);
      assert.ok(on.data?.enabledAt);
      assert.equal(audits(ada.id, 'account.two_step.enabled'), '1');

      // Password sign-in now asks for the emailed code instead of a session.
      const sessionsBefore = db(
        `SELECT count(*) FROM auth_sessions WHERE account_id='${ada.account}'`,
      );
      const challenged = await signIn('ada.new@example.test', THIRD_PASSWORD);
      // The password is accepted but no session opens: 401 two_step_required
      // with the challenge, and no credential.
      assert.equal(challenged.response.status, 401);
      assert.equal(challenged.data, undefined);
      assert.equal(challenged.error?.code, 'two_step_required');
      const challenge = (challenged.error as SignInRefusal | undefined)
        ?.twoStep;
      assert.ok(challenge);
      assert.equal(challenge.method, 'email_otp');
      assert.equal(challenge.destination, 'a••@example.test');
      assert.equal(
        db(
          `SELECT count(*) FROM auth_sessions WHERE account_id='${ada.account}'`,
        ),
        sessionsBefore,
      );
      // A wrong password still answers 401 unauthenticated, not a challenge.
      const wrongPassword = await signIn(
        'ada.new@example.test',
        'Wrong-Password-2026',
      );
      assert.equal(wrongPassword.response.status, 401);
      assert.equal(wrongPassword.error?.code, 'unauthenticated');
      assert.equal(
        (wrongPassword.error as SignInRefusal | undefined)?.twoStep,
        undefined,
      );
      await settle();
      const stepMessage = sent.find(
        (m) => m.deliveryId === challenge.challengeId,
      );
      assert.equal(stepMessage?.to, 'ada.new@example.test');
      assert.equal(
        stepMessage?.subject,
        'Your Becomuna two-step verification code',
      );
      const stepCode = mailbox.get(challenge.challengeId) ?? '';
      const finish = (code: string) =>
        anonymous.POST('/api/v1/auth/two-step-sessions', {
          body: {
            email: 'ada.new@example.test',
            challengeId: challenge.challengeId,
            code,
          },
        });
      assert.equal(
        (await finish(stepCode === '00000000' ? '11111111' : '00000000'))
          .response.status,
        401,
      );
      const finished = await finish(stepCode);
      assert.equal(finished.response.status, 201);
      const stepToken = finished.data?.credential ?? '';
      assert.ok(stepToken);
      assert.equal(finished.data?.authenticationMethod, 'password');
      assert.equal(
        (await as(stepToken).GET('/api/v1/me/personal-information')).data
          ?.email,
        'ada.new@example.test',
      );
      assert.equal((await finish(stepCode)).response.status, 401);
      // Email-code sign-in already proves the inbox: no second step.
      const emailCode = await anonymous.POST('/api/v1/auth/email-codes', {
        body: { email: 'ada.new@example.test', purpose: 'sign-in' },
      });
      assert.equal(emailCode.response.status, 202);
      await settle();
      const emailSession = await anonymous.POST('/api/v1/auth/email-sessions', {
        body: {
          email: 'ada.new@example.test',
          challengeId: emailCode.data?.challengeId ?? '',
          code: mailbox.get(emailCode.data?.challengeId ?? '') ?? '',
        },
      });
      assert.equal(emailSession.response.status, 201);
      // Accounts without two-step verification sign in as before.
      assert.equal(
        (await signIn('bob@example.test', 'Bob-Original-2026!')).response
          .status,
        201,
      );
      // Turning it off restores one-step password sign-in.
      await confirm(adaSession.token, THIRD_PASSWORD);
      const disabled = await me.PUT('/api/v1/me/two-step-verification', {
        body: { enabled: false },
      });
      assert.equal(disabled.data?.enabled, false);
      assert.equal(
        (await signIn('ada.new@example.test', THIRD_PASSWORD)).response.status,
        201,
      );
      assert.equal(audits(ada.id, 'account.two_step.disabled'), '1');

      // ---------------------------------------------------------------
      // Personal data export
      // ---------------------------------------------------------------
      const exported = await me.GET('/api/v1/me/data-export');
      assert.equal(exported.response.status, 200);
      assert.equal(exported.response.headers.get('cache-control'), 'no-store');
      assert.match(
        exported.response.headers.get('content-disposition') ?? '',
        /^attachment; filename="becomuna-account-export-\d{4}-\d{2}-\d{2}\.json"$/,
      );
      const document = exported.data;
      assert.equal(document?.format, 'becomuna.account-export.v1');
      assert.equal(document?.complete, true);
      assert.deepEqual(document?.account, {
        accountId: ada.account,
        personId: ada.id,
      });
      assert.equal(document?.personalInformation.email, 'ada.new@example.test');
      assert.equal(document?.preferences?.locale, 'fr-CA');
      assert.equal(document?.twoStepVerification?.enabled, false);
      assert.equal(document?.accountClosure.state, 'none');
      assert.ok((document?.security.sessions.length ?? 0) >= 1);
      assert.ok(
        document?.security.sessions.some(
          (row) => row.id === adaSession.sessionId,
        ),
      );
      assert.deepEqual(document?.purchases, { invoices: [], entitlements: [] });
      assert.equal(audits(ada.id, 'account.data.exported'), '1');
      // Nothing of Bob's is in Ada's export.
      assert.ok(!JSON.stringify(document).includes(bob.id));

      // ---------------------------------------------------------------
      // Account closure
      // ---------------------------------------------------------------
      assert.deepEqual((await me.GET('/api/v1/me/account-closure')).data, {
        state: 'none',
        closure: null,
      });
      stale(adaSession.sessionId);
      const closureUnconfirmed = await me.POST('/api/v1/me/account-closure');
      assert.equal(closureUnconfirmed.response.status, 403);
      assert.equal(
        (closureUnconfirmed.error as { code?: string }).code,
        'confirmation_required',
      );
      await confirm(adaSession.token, THIRD_PASSWORD);
      const scheduled = await me.POST('/api/v1/me/account-closure');
      assert.equal(scheduled.response.status, 201);
      assert.equal(scheduled.data?.state, 'scheduled');
      const closure = scheduled.data?.closure;
      assert.ok(closure);
      const graceDays =
        (Date.parse(closure.scheduledFor) - Date.parse(closure.requestedAt)) /
        86_400_000;
      assert.equal(graceDays, 30);
      const again = await me.POST('/api/v1/me/account-closure');
      assert.equal(again.response.status, 200);
      assert.equal(again.data?.closure?.id, closure.id);
      assert.equal(
        (await me.GET('/api/v1/me/account-closure')).data?.closure?.id,
        closure.id,
      );
      await settle();
      assert.ok(
        sent.some(
          (m) =>
            m.to === 'ada.new@example.test' &&
            m.subject === 'Your Becomuna account is scheduled to close',
        ),
      );
      const cancelled = await me.DELETE('/api/v1/me/account-closure');
      assert.equal(cancelled.response.status, 200);
      assert.deepEqual(cancelled.data, { state: 'none', closure: null });
      assert.equal(
        (await me.DELETE('/api/v1/me/account-closure')).response.status,
        404,
      );
      assert.equal(
        db(
          `SELECT (cancelled_at IS NOT NULL)::text FROM account_closure_requests WHERE id='${closure.id}'`,
        ),
        'true',
      );
      assert.equal(audits(ada.id, 'account.closure.requested'), '1');
      assert.equal(audits(ada.id, 'account.closure.cancelled'), '1');

      // The application role cannot read the new tables directly.
      for (const table of [
        'account_preferences',
        'account_email_changes',
        'account_two_step_settings',
        'account_closure_requests',
      ]) {
        assert.throws(() =>
          db(`SET ROLE becomuna_app; SELECT count(*) FROM ${table};`),
        );
      }
    } finally {
      await app?.close();
      psql(admin, `DROP DATABASE IF EXISTS ${databaseName} WITH (FORCE)`);
    }
  },
);
