import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import process from 'node:process';
import { URL } from 'node:url';
import pg from 'pg';

const required = (key) => {
  const value = process.env[key];
  if (!value) throw new Error(`${key} is required.`);
  return value;
};

async function main() {
  const [database, organization, rawEmail] = process.argv.slice(2);
  const email = rawEmail?.trim().toLowerCase();
  if (
    process.argv.length !== 5 ||
    database !== 'becomuna_v1' ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      organization || '',
    ) ||
    !email ||
    email.length > 320 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
    /\.(invalid|test|example|localhost)$/.test(email)
  ) {
    throw new Error(
      'Expected production database, organization UUID and real email.',
    );
  }

  const connection = required('MIGRATION_DATABASE_URL');
  const host = required('BECOMUNA_OWNER_DB_HOST');
  const principal = required('BECOMUNA_OWNER_DB_ROLE');
  const target = new URL(connection);
  if (
    process.env.BECOMUNA_DISPOSABLE === '1' ||
    !['postgres:', 'postgresql:'].includes(target.protocol) ||
    target.hostname !== host ||
    target.pathname !== `/${database}` ||
    decodeURIComponent(target.username) !== principal ||
    target.searchParams.get('sslmode') !== 'verify-full' ||
    target.hostname.includes('-pooler')
  ) {
    throw new Error('Unapproved production connection target.');
  }

  const root = new URL(
    '../packages/database/schema/migrations/',
    import.meta.url,
  );
  const manifest = JSON.parse(
    readFileSync(new URL('manifest.json', root), 'utf8'),
  ).migrations;
  for (const entry of manifest) {
    const digest = createHash('sha256')
      .update(readFileSync(new URL(entry.artifact, root)))
      .digest('hex');
    if (digest !== entry.schemaSha256) {
      throw new Error('Migration artifact checksum mismatch.');
    }
  }

  const client = new pg.Client({ connectionString: connection });
  await client.connect();
  try {
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const targetCheck = await client.query(
      `SELECT current_database() AS database, current_user AS principal,
        session_user AS session_principal,
        pg_get_userbyid(datdba) AS database_owner,
        COALESCE((SELECT ssl FROM pg_stat_ssl WHERE pid=pg_backend_pid()),false)
          AS encrypted
       FROM pg_database WHERE datname=current_database()`,
    );
    const current = targetCheck.rows[0];
    if (
      current.database !== database ||
      current.principal !== principal ||
      current.session_principal !== principal ||
      current.database_owner !== principal ||
      current.encrypted !== true
    ) {
      throw new Error('The connection is not the verified database owner.');
    }

    const ledger = await client.query(
      'SELECT version,model_sha256,schema_sha256 FROM becomuna_migration_history',
    );
    const ledgerReady =
      ledger.rowCount === manifest.length &&
      manifest.every((entry) =>
        ledger.rows.some(
          (row) =>
            row.version === entry.version &&
            row.model_sha256 === entry.modelSha256 &&
            row.schema_sha256 === entry.schemaSha256,
        ),
      );
    const checks = await client.query(
      `SELECT
         (SELECT count(*)::int FROM organizations o
          JOIN entity_refs e ON e.organization_id=o.id AND e.kind='organization'
          WHERE o.id=$1 AND o.name='Becomuna Platform' AND o.status='active')
          AS platform_scopes,
         (SELECT count(*)::int FROM roles r
          WHERE r.code='platform_operator'
            AND (SELECT array_agg(p.code ORDER BY p.code)
              FROM role_permissions rp JOIN permissions p ON p.id=rp.permission_id
              WHERE rp.role_id=r.id)
              = ARRAY['administer_accounts','establish_organization']::text[])
          AS canonical_roles,
         (SELECT count(*)::int FROM role_assignments a
          JOIN roles r ON r.id=a.role_id WHERE r.code='platform_operator')
          AS historical_assignments,
         (SELECT count(*)::int FROM person_contacts
          WHERE kind='email' AND lower(btrim(value))=$2)
          AS matching_contacts,
         (SELECT count(*)::int FROM native_access_invitations
          WHERE email=$2) AS matching_invitations,
         (SELECT count(*)::int FROM native_access_credentials
          WHERE email=$2) AS matching_credentials,
         (SELECT count(*)::int FROM auth_identities
          WHERE lower(btrim(subject))=$2) AS matching_identities`,
      [organization, email],
    );
    const state = checks.rows[0];
    const eligible =
      ledgerReady &&
      state.platform_scopes === 1 &&
      state.canonical_roles === 1 &&
      state.historical_assignments === 0 &&
      state.matching_contacts === 0 &&
      state.matching_invitations === 0 &&
      state.matching_credentials === 0 &&
      state.matching_identities === 0;
    await client.query('COMMIT');
    process.stdout.write(
      `${JSON.stringify(
        {
          database,
          ownerConnectionVerified: true,
          ledgerReady,
          ...state,
          eligibleForIndependentApproval: eligible,
          provisioningPerformed: false,
        },
        null,
        2,
      )}\n`,
    );
    if (!eligible) process.exitCode = 1;
  } finally {
    await client.end();
  }
}

main().catch(() => {
  process.stderr.write(
    'Platform owner preflight failed; verify the approved connection and target.\n',
  );
  process.exitCode = 1;
});
