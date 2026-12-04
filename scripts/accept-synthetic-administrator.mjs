import assert from 'node:assert/strict';
import process from 'node:process';
import { URL } from 'node:url';
import pg from 'pg';
import {
  createBecomunaClient,
  credentialStore,
} from '../packages/sdk/dist/index.js';

const required = (key) => {
  const value = process.env[key];
  if (!value) throw new Error(`${key} is required.`);
  return value;
};

assert.equal(required('BECOMUNA_ALLOW_SYNTHETIC_BOOTSTRAP'), '1');
const baseUrl = new URL(required('BECOMUNA_SYNTHETIC_API_URL'));
assert.equal(baseUrl.protocol, 'https:');
assert.equal(baseUrl.pathname, '/');
assert.equal(baseUrl.username + baseUrl.password, '');
assert.equal(baseUrl.search + baseUrl.hash, '');
const databaseUrl = required('MIGRATION_DATABASE_URL');
const target = new URL(databaseUrl);
assert.equal(target.hostname, required('BECOMUNA_BOOTSTRAP_DB_HOST'));
assert.equal(target.pathname, '/becomuna_v1');
assert.equal(target.searchParams.get('sslmode'), 'require');

const personId = '10000000-0000-4000-8000-000000001009';
const accountId = '10000003-0000-4000-8000-000000001009';
const assignmentId = '10000006-0000-4000-8000-000000001009';
const organizationId = '10000000-0000-4000-8000-000000000001';
const unrelatedId = '10000000-0000-4000-8000-000000000099';
const unrelatedAssignment = '10000006-0000-4000-8000-000000001010';
const credentials = credentialStore();
const api = createBecomunaClient({
  baseUrl: baseUrl.origin,
  accessToken: credentials.accessToken,
});
const db = new pg.Client({ connectionString: databaseUrl });
await db.connect();

try {
  const preflight = await db.query(
    `SELECT current_database() AS database, current_user AS owner,
            (SELECT count(*)::int FROM becomuna_migration_history) AS migrations,
            EXISTS (SELECT 1 FROM accounts a JOIN auth_identities i
                    ON i.account_id=a.id WHERE a.id=$1
                    AND a.status='active') AS bound`,
    [accountId],
  );
  assert.equal(preflight.rows[0].database, 'becomuna_v1');
  assert.equal(preflight.rows[0].owner, 'becomuna_dev_owner');
  assert.equal(preflight.rows[0].migrations, 19);
  assert.equal(preflight.rows[0].bound, true);

  const readiness = await api.GET('/api/v1/health/ready');
  assert.equal(readiness.response.status, 200);
  const login = await api.POST('/api/v1/auth/sessions', {
    body: { idToken: required('BECOMUNA_BOOTSTRAP_ID_TOKEN') },
  });
  assert.equal(login.response.status, 201);
  assert.ok(login.data?.credential, 'Missing API session credential.');
  credentials.replace(login.data.credential);
  assert.equal(login.data.accountId, accountId);
  assert.equal(login.data.personId, personId);

  // Confirm the API is using the approved database, not just matching IDs.
  const persistedSession = await db.query(
    'SELECT account_id FROM auth_sessions WHERE id=$1',
    [login.data.sessionId],
  );
  assert.equal(persistedSession.rowCount, 1);
  assert.equal(persistedSession.rows[0].account_id, accountId);

  const accept = () =>
    api.POST('/api/v1/role-assignments/{assignmentId}/acceptance', {
      params: { path: { assignmentId } },
    });
  const accepted = await accept();
  assert.equal(accepted.response.status, 200);
  assert.equal(accepted.data?.assignmentId, assignmentId);
  assert.equal(accepted.data?.state, 'active');
  const replay = await accept();
  assert.equal(replay.response.status, 200);
  assert.deepEqual(replay.data, accepted.data);

  const read = await api.GET('/api/v1/organizations/{organizationId}', {
    params: { path: { organizationId } },
  });
  assert.equal(read.response.status, 200);
  assert.equal(read.data?.id, organizationId);
  assert.equal(
    read.data?.entityRefId,
    organizationId.replace(/^10000000/, '10000001'),
  );

  const hidden = await api.GET('/api/v1/organizations/{organizationId}', {
    params: { path: { organizationId: unrelatedId } },
  });
  assert.equal(hidden.response.status, 404);
  const denied = await api.POST(
    '/api/v1/role-assignments/{assignmentId}/acceptance',
    { params: { path: { assignmentId: unrelatedAssignment } } },
  );
  assert.equal(denied.response.status, 404);

  const persisted = await db.query(
    `SELECT id, person_id, valid_from::text AS accepted_at,
            valid_from<=now() AND revoked_at IS NULL AS active
     FROM role_assignments WHERE id=ANY($1::uuid[]) ORDER BY id`,
    [[assignmentId, unrelatedAssignment]],
  );
  assert.equal(persisted.rowCount, 2);
  assert.equal(persisted.rows[0].id, assignmentId);
  assert.equal(persisted.rows[0].person_id, personId);
  assert.equal(persisted.rows[0].active, true);
  assert.equal(persisted.rows[1].id, unrelatedAssignment);
  assert.equal(persisted.rows[1].active, false);
  assert.equal(persisted.rows[1].accepted_at, 'infinity');
  process.stdout.write('Synthetic administrator SDK acceptance passed.\n');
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
