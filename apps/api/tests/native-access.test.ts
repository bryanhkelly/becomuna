import assert from 'node:assert/strict';
import test from 'node:test';
import type { Database, Sql } from '../src/foundation/database.js';
import {
  digestInvitationCode,
  digestRateLimitScope,
  hashAccessCode,
  normalizeAccessEmail,
  verifyAccessCode,
} from '../src/foundation/native-access.js';
import { createIdentityService } from '../src/modules/identity/service.js';

void test('native access codes use salted scrypt hashes', async () => {
  const accessCode = 'correct horse battery staple';
  const first = await hashAccessCode(accessCode);
  const second = await hashAccessCode(accessCode);

  assert.match(first, /^scrypt\$16384\$8\$1\$/);
  assert.notEqual(first, second);
  assert.equal(await verifyAccessCode(accessCode, first), true);
  assert.equal(await verifyAccessCode('incorrect access code', first), false);
  assert.equal(await verifyAccessCode(accessCode), false);
});

void test('native access identity values are canonicalized and private', () => {
  assert.equal(
    normalizeAccessEmail('  Person@Example.invalid '),
    'person@example.invalid',
  );
  assert.throws(() => normalizeAccessEmail('not-an-email'), /email/);
  assert.match(
    digestInvitationCode('private invitation code'),
    /^[a-f0-9]{64}$/,
  );
  assert.match(
    digestRateLimitScope('person@example.invalid'),
    /^[a-f0-9]{64}$/,
  );
  assert.notEqual(
    digestInvitationCode('private invitation code'),
    'private invitation code',
  );
});

void test('native sessions use the common workspace without OIDC', async () => {
  const accessCode = 'synthetic access code';
  const credentialHash = await hashAccessCode(accessCode);
  let sessionRows = 0;
  const sql: Sql = {
    async query(text) {
      await Promise.resolve();
      if (text.includes('claim_native_login_attempt')) {
        return { rows: [{ allowed: true }] } as never;
      }
      if (text.includes('find_native_access_credential')) {
        return {
          rows: [
            {
              account_id: '10000003-0000-4000-8000-000000001009',
              credential_hash: credentialHash,
              expires_at: new Date(Date.now() + 60_000),
              disabled_at: null,
              account_status: 'active',
            },
          ],
        } as never;
      }
      if (text.includes('issue_two_step_sign_in_challenge')) {
        return { rows: [{ outcome: 'not_required' }] } as never;
      }
      if (text.includes('open_checked_native_session')) {
        sessionRows += 1;
        return {
          rows: [
            {
              session_id: '10000009-0000-4000-8000-000000001009',
              account_id: '10000003-0000-4000-8000-000000001009',
              person_id: '10000000-0000-4000-8000-000000001009',
              given_name: 'Alex',
              family_name: 'Platform Administrator',
              grant_id: '10000004-0000-4000-8000-000000001009',
              expires_at: new Date(Date.now() + 60_000),
            },
          ],
        } as never;
      }
      if (text.includes('actor_workspaces')) {
        return {
          rows: [
            {
              organization_id: '10000000-0000-4000-8000-000000000001',
              organization_name: 'Becomuna Platform',
              operation_id: null,
              operation_name: null,
              site_id: null,
              site_name: null,
              role_code: 'platform_operator',
              permission_code: 'administer_accounts',
              site_scoped: false,
            },
          ],
        } as never;
      }
      return { rows: [] } as never;
    },
  };
  const database: Database = {
    run: (_options, work) => work(sql),
    readiness: () => Promise.resolve({ ok: true }),
    close: () => Promise.resolve(),
  };
  const service = createIdentityService(database, undefined);

  const session = await service.authenticate(
    { email: ' PERSONA-000000001009@EXAMPLE.INVALID ', accessCode },
    '127.0.0.1',
  );

  assert.equal(sessionRows, 1);
  assert.equal(session['authenticationMethod'], 'password');
  assert.equal(session['personId'], '10000000-0000-4000-8000-000000001009');
  assert.deepEqual(session['workspace'], {
    state: 'resolved',
    organizationId: '10000000-0000-4000-8000-000000000001',
    organizationName: 'Becomuna Platform',
    operationId: null,
    operationName: null,
    siteId: null,
    siteName: null,
    siteScoped: false,
    roles: ['platform_operator'],
    capabilities: ['administer_accounts'],
    operationIds: [],
  });
});

void test('unconfigured email recovery fails closed before account lookup', async () => {
  const service = createIdentityService(
    {
      run: () => Promise.reject(new Error('unexpected database lookup')),
      readiness: () => Promise.resolve({ ok: true }),
      close: () => Promise.resolve(),
    },
    undefined,
  );
  for (const purpose of ['reset', 'sign-in'] as const) {
    await assert.rejects(
      service.requestEmailCode('person@example.test', purpose, '127.0.0.1'),
      { statusCode: 503, code: 'unavailable' },
    );
  }
});
