import process from 'node:process';
import pg from 'pg';

const [database, organization, rawEmail] = process.argv.slice(2);
const databaseUrl = process.env.MIGRATION_DATABASE_URL;
const email = rawEmail?.trim().toLowerCase();
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function main() {
  if (
    process.argv.length !== 5 ||
    !database ||
    !organization ||
    !uuid.test(organization) ||
    !email ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
    !databaseUrl
  ) {
    throw new Error(
      'Expected database name, platform organization UUID, owner email, and MIGRATION_DATABASE_URL.',
    );
  }

  const client = new pg.Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    await client.query('BEGIN READ ONLY');
    const target = await client.query('SELECT current_database() AS name');
    if (target.rows[0]?.name !== database) {
      throw new Error('Database target mismatch.');
    }
    const result = await client.query(
      `SELECT
        EXISTS (
          SELECT 1 FROM organizations o JOIN entity_refs e
            ON e.organization_id=o.id AND e.kind='organization'
          WHERE o.id=$1
        ) AS platform_scope_exists,
        EXISTS (
          SELECT 1 FROM roles r
          WHERE r.code='platform_operator'
            AND (
              SELECT count(DISTINCT p.code) FROM role_permissions rp
              JOIN permissions p ON p.id=rp.permission_id
              WHERE rp.role_id=r.id
                AND p.code IN ('establish_organization','administer_accounts')
            )=2
        ) AS canonical_role_ready,
        (
          SELECT count(DISTINCT p.id)::int
          FROM persons p JOIN person_contacts c ON c.person_id=p.id
          WHERE c.kind='email' AND lower(c.value)=$2
        ) AS matching_people,
        EXISTS (
          SELECT 1 FROM persons p
          JOIN person_contacts c ON c.person_id=p.id
          JOIN account_person_grants g ON g.person_id=p.id
          JOIN accounts a ON a.id=g.account_id
          JOIN native_access_credentials nc ON nc.account_id=a.id
          JOIN auth_identities ai ON ai.account_id=a.id
          JOIN role_assignments ra ON ra.person_id=p.id
          JOIN roles r ON r.id=ra.role_id
          JOIN entity_refs e ON e.id=ra.scope_id
          WHERE p.status='active' AND c.kind='email' AND lower(c.value)=$2
            AND c.verified_at IS NOT NULL AND g.grant_kind='self'
            AND g.revoked_at IS NULL AND g.valid_from<=now()
            AND (g.valid_to IS NULL OR g.valid_to>now())
            AND a.status='active' AND a.disabled_at IS NULL
            AND nc.email=$2 AND nc.disabled_at IS NULL AND nc.expires_at>now()
            AND ai.issuer='urn:becomuna:native' AND ai.subject=$2
            AND r.code='platform_operator' AND e.kind='organization'
            AND e.organization_id=$1 AND ra.revoked_at IS NULL
            AND ra.valid_from<=now()
            AND (ra.valid_to IS NULL OR ra.valid_to>now())
        ) AS owner_active`,
      [organization, email],
    );
    const status = result.rows[0];
    await client.query('COMMIT');
    process.stdout.write(`${JSON.stringify(status, null, 2)}\n`);
    if (
      !status.platform_scope_exists ||
      !status.canonical_role_ready ||
      status.matching_people !== 1 ||
      !status.owner_active
    ) {
      process.exitCode = 1;
    }
  } finally {
    await client.end();
  }
}

main().catch(() => {
  process.stderr.write(
    'Platform owner readiness check failed. Verify the target and connection.\n',
  );
  process.exitCode = 1;
});
