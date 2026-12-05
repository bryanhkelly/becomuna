import assert from 'node:assert/strict';
import process from 'node:process';
import { URL } from 'node:url';
import { createHash } from 'node:crypto';
import pg from 'pg';
import { deterministicId } from '../apps/api/dist/foundation/identity.js';
import { hashAccessCode } from '../apps/api/dist/foundation/native-access.js';
import {
  syntheticInvitationCode,
  syntheticNativeEmail,
  syntheticNativePersonas,
} from './synthetic-native-personas.mjs';

// Owner-gated bootstrap for all reserved synthetic personas.
// It prepares native access invitations; activation remains an HTTP operation.
const required = (key) => {
  const value = process.env[key];
  if (!value) throw new Error(`${key} is required.`);
  return value;
};

assert.equal(required('BECOMUNA_ALLOW_SYNTHETIC_BOOTSTRAP'), '1');
assert.equal(required('BECOMUNA_DISPOSABLE'), '1');
const databaseUrl = required('MIGRATION_DATABASE_URL');
const expectedHost = required('BECOMUNA_BOOTSTRAP_DB_HOST');
const expectedDatabase = required('BECOMUNA_BOOTSTRAP_DB_NAME');
const expectedOwner = required('BECOMUNA_BOOTSTRAP_DB_OWNER');
assert.match(
  expectedDatabase,
  /^becomuna_test_[a-z0-9_]+$/,
  'Synthetic native bootstrap is restricted to disposable test databases.',
);
const target = new URL(databaseUrl);
assert.equal(target.hostname, expectedHost, 'Unexpected database host.');
assert.equal(
  target.pathname,
  `/${expectedDatabase}`,
  'Unexpected database name.',
);
if (!['127.0.0.1', 'localhost', '::1'].includes(expectedHost)) {
  assert.equal(target.searchParams.get('sslmode'), 'require');
}
const bootstrapSecret = required('BECOMUNA_SYNTHETIC_BOOTSTRAP_SECRET');
const accessCode = required('BECOMUNA_SYNTHETIC_ACCESS_CODE');
assert.ok(
  bootstrapSecret.length >= 32,
  'Use a long synthetic bootstrap secret.',
);
assert.ok(accessCode.length >= 12, 'Use a long synthetic access code.');
const credentialHash = await hashAccessCode(accessCode);

const client = new pg.Client({ connectionString: databaseUrl });
await client.connect();
try {
  await client.query('BEGIN');
  await client.query('SELECT pg_advisory_xact_lock(847300)');
  const targetCheck = await client.query(
    `SELECT current_database() AS database, current_user AS owner,
            (SELECT count(*)::int FROM becomuna_migration_history) AS migrations`,
  );
  assert.equal(targetCheck.rows[0].database, expectedDatabase);
  assert.equal(targetCheck.rows[0].owner, expectedOwner);
  const migration = await client.query(
    "SELECT 1 FROM becomuna_migration_history WHERE version='0054-native-access'",
  );
  assert.equal(
    migration.rowCount,
    1,
    'Native authentication migration missing.',
  );
  for (const persona of syntheticNativePersonas) {
    const email = syntheticNativeEmail(persona.personId);
    const invitationCode = syntheticInvitationCode(bootstrapSecret, persona);
    const invitationId = deterministicId([
      'synthetic-native-bootstrap-invitation',
      persona.accountId,
    ]);
    const tokenDigest = createHash('sha256')
      .update(invitationCode, 'utf8')
      .digest('hex');
    const prerequisite = await client.query(
      `SELECT a.status, ra.valid_from='infinity' AS pending_role
       FROM accounts a
       JOIN account_person_grants g ON g.account_id=a.id
       JOIN role_assignments ra ON ra.person_id=g.person_id
       WHERE a.id=$1 AND g.person_id=$2 AND ra.id=$3
         AND g.grant_kind='self' AND g.revoked_at IS NULL
         AND g.valid_from<=now() AND (g.valid_to IS NULL OR g.valid_to>now())
         AND ra.revoked_at IS NULL
         AND (ra.valid_to IS NULL OR ra.valid_to>now())
       FOR UPDATE OF a`,
      [persona.accountId, persona.personId, persona.assignmentId],
    );
    assert.equal(
      prerequisite.rowCount,
      1,
      `Bootstrap prerequisite missing for ${persona.key}.`,
    );
    const existing = await client.query(
      `SELECT id, account_id, email, token_digest, accepted_at, revoked_at,
              expires_at > now() AS unexpired
       FROM native_access_invitations
       WHERE account_id=$1 OR id=$2 ORDER BY id`,
      [persona.accountId, invitationId],
    );
    const credential = await client.query(
      'SELECT id FROM native_access_credentials WHERE account_id=$1',
      [persona.accountId],
    );
    if (credential.rowCount === 0 && prerequisite.rows[0].status === 'active') {
      const credentialId = deterministicId([
        'synthetic-native-credential',
        persona.accountId,
      ]);
      const identityId = deterministicId([
        'synthetic-native-identity',
        persona.accountId,
      ]);
      await client.query(
        `INSERT INTO native_access_credentials(
           id,account_id,email,credential_hash,expires_at
         ) VALUES ($1,$2,$3,$4,clock_timestamp()+interval '365 days')`,
        [credentialId, persona.accountId, email, credentialHash],
      );
      await client.query(
        `INSERT INTO auth_identities(id,account_id,issuer,subject)
         VALUES ($1,$2,'urn:becomuna:native',$3)`,
        [identityId, persona.accountId, email],
      );
    } else if (credential.rowCount === 0) {
      assert.equal(prerequisite.rows[0].status, 'pending');
      assert.equal(prerequisite.rows[0].pending_role, true);
      if (existing.rowCount === 0) {
        await client.query(
          `INSERT INTO native_access_invitations(
             id,account_id,person_id,organization_id,email,token_digest,
             expires_at,created_by_person_id
           ) VALUES ($1,$2,$3,$4,$5,$6,clock_timestamp()+interval '7 days',$3)`,
          [
            invitationId,
            persona.accountId,
            persona.personId,
            persona.organizationId,
            email,
            tokenDigest,
          ],
        );
      } else {
        assert.equal(existing.rowCount, 1);
        assert.equal(existing.rows[0].account_id, persona.accountId);
        assert.equal(existing.rows[0].email, email);
        assert.equal(existing.rows[0].token_digest, tokenDigest);
        assert.equal(existing.rows[0].accepted_at, null);
        assert.equal(existing.rows[0].revoked_at, null);
        if (!existing.rows[0].unexpired) {
          await client.query(
            `UPDATE native_access_invitations
             SET expires_at=clock_timestamp()+interval '7 days'
             WHERE id=$1 AND accepted_at IS NULL AND revoked_at IS NULL`,
            [invitationId],
          );
        }
      }
    } else {
      assert.equal(prerequisite.rows[0].status, 'active');
    }
  }
  await client.query('COMMIT');
  process.stdout.write(
    'Native invitations verified for all reserved synthetic personas. Accept them through the canonical API script.\n',
  );
} catch (error) {
  await client.query('ROLLBACK');
  throw error;
} finally {
  await client.end();
}
