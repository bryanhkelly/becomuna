import assert from 'node:assert/strict';
import process from 'node:process';
import { URL } from 'node:url';
import pg from 'pg';
import {
  createBecomunaClient,
  credentialStore,
} from '../packages/sdk/dist/index.js';
import {
  syntheticInvitationCode,
  syntheticNativeEmail,
  syntheticNativePersonas,
} from './synthetic-native-personas.mjs';

const required = (key) => {
  const value = process.env[key];
  if (!value) throw new Error(`${key} is required.`);
  return value;
};

assert.equal(required('BECOMUNA_ALLOW_SYNTHETIC_BOOTSTRAP'), '1');
assert.equal(required('BECOMUNA_DISPOSABLE'), '1');
const baseUrl = new URL(required('BECOMUNA_SYNTHETIC_API_URL'));
if (!['127.0.0.1', 'localhost', '::1'].includes(baseUrl.hostname)) {
  assert.equal(baseUrl.protocol, 'https:');
} else {
  assert.ok(['http:', 'https:'].includes(baseUrl.protocol));
}
assert.equal(baseUrl.pathname, '/');
assert.equal(baseUrl.username + baseUrl.password, '');
assert.equal(baseUrl.search + baseUrl.hash, '');
const databaseUrl = required('MIGRATION_DATABASE_URL');
const target = new URL(databaseUrl);
const expectedDatabase = required('BECOMUNA_BOOTSTRAP_DB_NAME');
const expectedOwner = required('BECOMUNA_BOOTSTRAP_DB_OWNER');
assert.equal(target.hostname, required('BECOMUNA_BOOTSTRAP_DB_HOST'));
assert.equal(target.pathname, `/${expectedDatabase}`);
if (!['127.0.0.1', 'localhost', '::1'].includes(target.hostname)) {
  assert.equal(target.searchParams.get('sslmode'), 'require');
}

const bootstrapSecret = required('BECOMUNA_SYNTHETIC_BOOTSTRAP_SECRET');
const accessCode = required('BECOMUNA_SYNTHETIC_ACCESS_CODE');
assert.ok(
  bootstrapSecret.length >= 32,
  'Use a long synthetic bootstrap secret.',
);
assert.ok(accessCode.length >= 12, 'Use a long synthetic access code.');
const platformPersona = syntheticNativePersonas.find(
  (persona) => persona.key === 'platform-administrator',
);
const unrelatedPersona = syntheticNativePersonas.find(
  (persona) => persona.key === 'unrelated-tenant-administrator',
);
assert.ok(platformPersona, 'Platform administrator persona missing.');
assert.ok(unrelatedPersona, 'Unrelated administrator persona missing.');
const unrelatedId = unrelatedPersona.organizationId;
const credentials = credentialStore();
const api = createBecomunaClient({
  baseUrl: baseUrl.origin,
  accessToken: credentials.accessToken,
});
const db = new pg.Client({ connectionString: databaseUrl });
await db.connect();

try {
  const migration = await db.query(
    "SELECT 1 FROM becomuna_migration_history WHERE version='0054-native-access'",
  );
  assert.equal(
    migration.rowCount,
    1,
    'Native authentication migration missing.',
  );
  const readiness = await api.GET('/api/v1/health/ready');
  assert.equal(readiness.response.status, 200);

  for (const persona of syntheticNativePersonas) {
    const email = syntheticNativeEmail(persona.personId);
    const preflight = await db.query(
      `SELECT current_database() AS database, current_user AS owner,
              EXISTS (SELECT 1 FROM native_access_invitations i
                      WHERE i.account_id=$1 AND i.accepted_at IS NULL
                        AND i.revoked_at IS NULL AND i.expires_at>now()) AS invited,
              EXISTS (SELECT 1 FROM native_access_credentials c
                      WHERE c.account_id=$1 AND c.disabled_at IS NULL) AS bound`,
      [persona.accountId],
    );
    assert.equal(preflight.rows[0].database, expectedDatabase);
    assert.equal(preflight.rows[0].owner, expectedOwner);
    assert.ok(preflight.rows[0].invited || preflight.rows[0].bound);
    const login = preflight.rows[0].bound
      ? await api.POST('/api/v1/auth/sessions', {
          body: { email, accessCode },
        })
      : await api.POST('/api/v1/auth/registrations', {
          body: {
            email,
            invitationCode: syntheticInvitationCode(bootstrapSecret, persona),
            accessCode,
          },
        });
    assert.equal(login.response.status, 201, persona.key);
    assert.ok(login.data?.credential, `Missing session for ${persona.key}.`);
    assert.equal(login.data.authenticationMethod, 'password');
    credentials.replace(login.data.credential);
    assert.equal(login.data.accountId, persona.accountId);
    assert.equal(login.data.personId, persona.personId);

    const persistedSession = await db.query(
      'SELECT account_id FROM auth_sessions WHERE id=$1',
      [login.data.sessionId],
    );
    assert.equal(persistedSession.rowCount, 1);
    assert.equal(persistedSession.rows[0].account_id, persona.accountId);

    const assignments = await db.query(
      `SELECT id FROM role_assignments
       WHERE person_id=$1 AND revoked_at IS NULL
         AND (id=$2 OR id::text LIKE '10000007-%'
              OR id='10000008-0000-4000-8000-000000001009')
       ORDER BY id`,
      [persona.personId, persona.assignmentId],
    );
    assert.equal(assignments.rowCount, persona === platformPersona ? 10 : 1);
    for (const row of assignments.rows) {
      const accept = () =>
        api.POST('/api/v1/role-assignments/{assignmentId}/acceptance', {
          params: { path: { assignmentId: row.id } },
        });
      const accepted = await accept();
      assert.equal(accepted.response.status, 200, persona.key);
      assert.equal(accepted.data?.assignmentId, row.id);
      assert.equal(accepted.data?.state, 'active');
      const replay = await accept();
      assert.equal(replay.response.status, 200, persona.key);
      assert.deepEqual(replay.data, accepted.data);
    }

    const refreshedLogout = await api.DELETE('/api/v1/auth/sessions/current');
    assert.equal(refreshedLogout.response.status, 204);
    credentials.replace('');
    const refreshedLogin = await api.POST('/api/v1/auth/sessions', {
      headers: { 'x-becomuna-organization': persona.organizationId },
      body: { email, accessCode },
    });
    assert.equal(refreshedLogin.response.status, 201);
    assert.ok(refreshedLogin.data?.credential);
    credentials.replace(refreshedLogin.data.credential);
    const sessionHeaders = {
      'x-becomuna-organization': persona.organizationId,
    };
    const current = await api.GET('/api/v1/auth/sessions/current', {
      headers: sessionHeaders,
    });
    assert.equal(current.response.status, 200);
    assert.equal(current.data?.personId, persona.personId);
    if (persona === platformPersona) {
      assert.ok(current.data?.workspace.roles.includes('platform_operator'));
      const hidden = await api.GET('/api/v1/organizations/{organizationId}', {
        headers: sessionHeaders,
        params: { path: { organizationId: unrelatedId } },
      });
      assert.equal(hidden.response.status, 404);
    }

    const logout = await api.DELETE('/api/v1/auth/sessions/current');
    assert.equal(logout.response.status, 204);
    credentials.replace('');
  }

  const persisted = await db.query(
    `SELECT
       (SELECT count(*) FROM accounts WHERE id::text LIKE '10000003-%'
        AND status='active') AS active_accounts,
       (SELECT count(*) FROM native_access_credentials
        WHERE account_id::text LIKE '10000003-%'
        AND disabled_at IS NULL) AS native_credentials,
       (SELECT count(*) FROM auth_identities
        WHERE issuer='urn:becomuna:native'
        AND account_id::text LIKE '10000003-%') AS native_identities,
       (SELECT count(*) FROM role_assignments
        WHERE person_id::text LIKE '10000000-0000-4000-8000-0000000010%'
        AND valid_from<=now() AND revoked_at IS NULL) AS active_assignments`,
  );
  assert.equal(Number(persisted.rows[0].active_accounts), 10);
  assert.equal(Number(persisted.rows[0].native_credentials), 10);
  assert.equal(Number(persisted.rows[0].native_identities), 10);
  const expectedAssignments = [
    ...syntheticNativePersonas.map((persona) => persona.assignmentId),
    '10000008-0000-4000-8000-000000001009',
    ...Array.from(
      { length: 8 },
      (_, index) => `10000007-0000-4000-8000-0000000000${11 + index}`,
    ),
  ].sort();
  assert.equal(
    Number(persisted.rows[0].active_assignments),
    expectedAssignments.length,
  );
  const activeAssignments = await db.query(
    `SELECT id FROM role_assignments
      WHERE person_id = ANY($1::uuid[])
        AND valid_from<=now() AND revoked_at IS NULL
        AND (valid_to IS NULL OR valid_to>now())
      ORDER BY id`,
    [syntheticNativePersonas.map((persona) => persona.personId)],
  );
  assert.deepEqual(
    activeAssignments.rows.map((row) => row.id),
    expectedAssignments,
  );
  process.stdout.write('Synthetic native sessions for all personas passed.\n');
} finally {
  try {
    if (credentials.accessToken()) {
      const logout = await api.DELETE('/api/v1/auth/sessions/current');
      assert.equal(logout.response.status, 204);
    }
  } finally {
    credentials.replace('');
    await db.end();
  }
}
