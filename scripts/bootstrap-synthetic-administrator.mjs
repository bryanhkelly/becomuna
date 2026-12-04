import assert from 'node:assert/strict';
import process from 'node:process';
import { URL } from 'node:url';
import pg from 'pg';
import {
  createIdentityVerifier,
  deterministicId,
} from '../apps/api/dist/foundation/identity.js';

// One-time operator bootstrap, not an HTTP endpoint. Never accepts an
// unverified issuer/subject or activates a role or creates a session.
const required = (key) => {
  const value = process.env[key];
  if (!value) throw new Error(`${key} is required.`);
  return value;
};

assert.equal(required('BECOMUNA_ALLOW_SYNTHETIC_BOOTSTRAP'), '1');
const databaseUrl = required('MIGRATION_DATABASE_URL');
const expectedHost = required('BECOMUNA_BOOTSTRAP_DB_HOST');
const target = new URL(databaseUrl);
assert.equal(target.hostname, expectedHost, 'Unexpected database host.');
assert.equal(target.pathname, '/becomuna_v1', 'Unexpected database name.');
assert.equal(target.searchParams.get('sslmode'), 'require');

const issuer = required('OIDC_ISSUER');
const audience = required('OIDC_AUDIENCE');
const jwksUri = required('OIDC_JWKS_URI');
for (const url of [issuer, jwksUri]) {
  const parsed = new URL(url);
  assert.equal(parsed.protocol, 'https:');
  assert.ok(!parsed.hostname.endsWith('.local'));
  assert.ok(!parsed.hostname.endsWith('.invalid'));
}
const expectedSubject = required('BECOMUNA_BOOTSTRAP_SUBJECT');
const personId = '10000000-0000-4000-8000-000000001009';
const accountId = '10000003-0000-4000-8000-000000001009';
const assignmentId = '10000006-0000-4000-8000-000000001009';
const organizationId = '10000000-0000-4000-8000-000000000001';
const identity = await createIdentityVerifier({
  issuer,
  audience,
  jwksUri,
}).verify(required('BECOMUNA_BOOTSTRAP_ID_TOKEN'));
assert.equal(identity.subject, expectedSubject, 'Unexpected verified subject.');
assert.ok(identity.expiresAt.getTime() > Date.now());

const client = new pg.Client({ connectionString: databaseUrl });
await client.connect();
try {
  await client.query('BEGIN');
  await client.query('SELECT pg_advisory_xact_lock(847300)');
  const targetCheck = await client.query(
    `SELECT current_database() AS database, current_user AS owner,
            (SELECT count(*)::int FROM becomuna_migration_history) AS migrations`,
  );
  assert.equal(targetCheck.rows[0].database, 'becomuna_v1');
  assert.equal(targetCheck.rows[0].owner, 'becomuna_dev_owner');
  assert.equal(targetCheck.rows[0].migrations, 19);
  assert.ok(identity.expiresAt.getTime() > Date.now());
  const prerequisite = await client.query(
    `SELECT a.status, ra.valid_from='infinity' AS pending_role FROM accounts a
     JOIN account_person_grants g ON g.account_id=a.id
     JOIN role_assignments ra ON ra.person_id=g.person_id
     JOIN roles r ON r.id=ra.role_id
     JOIN entity_refs e ON e.id=ra.scope_id
     WHERE a.id=$1 AND g.person_id=$2 AND ra.id=$3
       AND e.organization_id=$4 AND e.kind='organization'
       AND r.code='organization_administrator'
       AND g.grant_kind='self' AND g.revoked_at IS NULL
       AND g.valid_from<=now() AND (g.valid_to IS NULL OR g.valid_to>now())
       AND ra.revoked_at IS NULL
       AND (ra.valid_to IS NULL OR ra.valid_to>now())
       AND EXISTS (SELECT 1 FROM becomuna_migration_history
                   WHERE version='0019-funding-index-alignment')
     FOR UPDATE OF a`,
    [accountId, personId, assignmentId, organizationId],
  );
  assert.equal(prerequisite.rowCount, 1, 'Bootstrap prerequisite missing.');
  const existing = await client.query(
    'SELECT account_id, issuer, subject FROM auth_identities ORDER BY id',
  );
  if (existing.rowCount === 0) {
    assert.equal(prerequisite.rows[0].status, 'pending');
    assert.equal(prerequisite.rows[0].pending_role, true);
    await client.query(
      `INSERT INTO auth_identities (id,account_id,issuer,subject)
       VALUES ($1,$2,$3,$4)`,
      [
        deterministicId(['synthetic-bootstrap', accountId]),
        accountId,
        identity.issuer,
        identity.subject,
      ],
    );
    await client.query(
      "UPDATE accounts SET status='active' WHERE id=$1 AND status='pending'",
      [accountId],
    );
  } else {
    // An exact replay is harmless; an established identity is never replaced.
    assert.equal(existing.rowCount, 1, 'Database is no longer unbound.');
    assert.equal(existing.rows[0].account_id, accountId);
    assert.equal(existing.rows[0].issuer, identity.issuer);
    assert.equal(existing.rows[0].subject, identity.subject);
    assert.equal(prerequisite.rows[0].status, 'active');
  }
  await client.query('COMMIT');
  process.stdout.write(
    'Verified first synthetic administrator identity bound. Accept the pending role through the HTTP API.\n',
  );
} catch (error) {
  await client.query('ROLLBACK');
  throw error;
} finally {
  await client.end();
}
