import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createServer, type Server } from 'node:http';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { exportJWK, generateKeyPair, SignJWT, type JWK } from 'jose';
import {
  createBecomunaClient,
  credentialStore,
} from '../../../../packages/sdk/src/index.js';
import {
  approveShcuRevision,
  loadSetupDocument,
  runShcuSetup,
  SHCU,
} from '../../../../scripts/shcu-production-setup.mjs';
import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config.js';
import { createDatabase } from '../../src/foundation/database.js';

// Rehearses scripts/shcu-production-setup.mjs through the real Fastify app on
// a disposable database. The production owner and platform scope are replaced
// by the synthetic outsider persona with a pending platform_operator
// assignment; every other identity and payload is the production plan.
const DATABASE = 'becomuna_test_shcu_setup';
const ISSUER = 'https://identity.test.becomuna.local';
const AUDIENCE = 'becomuna-api';
const PASSWORD = 'foundation-test';
const adminUrl = process.env['BECOMUNA_ADMIN_URL'];
const suppliedRuntimeUrl = process.env['BECOMUNA_RUNTIME_URL'];
const runtimeUrl = (() => {
  if (suppliedRuntimeUrl) {
    const url = new URL(suppliedRuntimeUrl);
    url.pathname = `/${DATABASE}`;
    return url.toString();
  }
  const url = new URL(adminUrl ?? 'postgresql://127.0.0.1:5432/postgres');
  url.username = 'becomuna_api_runtime';
  url.password = PASSWORD;
  url.pathname = `/${DATABASE}`;
  return url.toString();
})();

const OUTSIDER = 'f1000000-0000-4000-8000-000000000027';
const PLATFORM_SCOPE_REF = 'f1000000-0000-4000-8000-0000000000e1';
const PENDING_ASSIGNMENT = 'f6c00000-0000-4000-8000-000000000001';
const REVIEWER = 'f1000000-0000-4000-8000-000000000021';
const EVIDENCE = {
  asset: 'f6c00000-0000-4000-8000-000000000002',
  document: 'f6c00000-0000-4000-8000-000000000003',
  version: 'f6c00000-0000-4000-8000-000000000004',
  reviewerAssignment: 'f6c00000-0000-4000-8000-000000000005',
} as const;

function assertDisposable(name: string): void {
  if (
    ['becomuna_v1', 'becomuna_dev', 'becomuna_integration'].includes(name) ||
    !name.startsWith('becomuna_test_')
  ) {
    throw new Error(`Refusing to use database ${name}.`);
  }
  if (process.env['BECOMUNA_DISPOSABLE'] !== '1') {
    throw new Error('BECOMUNA_DISPOSABLE=1 is required.');
  }
}

function psql(database: string, sql: string, file?: string): string {
  if (database !== 'postgres') assertDisposable(database);
  const command = file ? ['-f', file] : ['-At', '-c', sql];
  const prefix = ['-v', 'ON_ERROR_STOP=1', '-X', '-q'];
  if (adminUrl) {
    const url = new URL(adminUrl);
    url.pathname = `/${database}`;
    return execFileSync('psql', [...prefix, '-d', url.toString(), ...command], {
      encoding: 'utf8',
    });
  }
  return execFileSync(
    'sudo',
    ['-u', 'postgres', 'psql', ...prefix, '-d', database, ...command],
    { encoding: 'utf8' },
  );
}

const scalar = (sql: string) => psql(DATABASE, sql).trim();

function resetDatabase(): void {
  assertDisposable(DATABASE);
  if (suppliedRuntimeUrl && !adminUrl) {
    throw new Error('An explicit admin URL is required with a runtime URL.');
  }
  if (
    adminUrl &&
    !['localhost', '127.0.0.1', '[::1]'].includes(new URL(adminUrl).hostname)
  ) {
    throw new Error('The SHCU rehearsal only runs on a local database.');
  }
  psql('postgres', `DROP DATABASE IF EXISTS ${DATABASE} WITH (FORCE)`);
  psql('postgres', `CREATE DATABASE ${DATABASE}`);
  const migrationUrl = adminUrl
    ? new URL(adminUrl)
    : new URL(`postgresql:///${DATABASE}`);
  migrationUrl.pathname = `/${DATABASE}`;
  execFileSync(process.execPath, ['scripts/db-migrate.mjs'], {
    cwd: fileURLToPath(new URL('../../../../', import.meta.url)),
    env: {
      ...process.env,
      MIGRATION_DATABASE_URL: migrationUrl.toString(),
      BECOMUNA_ALLOW_DATABASE_MIGRATION: '1',
    },
    stdio: 'ignore',
  });
  psql(
    DATABASE,
    suppliedRuntimeUrl
      ? `GRANT CONNECT ON DATABASE ${DATABASE} TO becomuna_api_runtime;`
      : `DO $$ BEGIN
           CREATE ROLE becomuna_api_runtime LOGIN PASSWORD '${PASSWORD}'
             NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT;
         EXCEPTION WHEN duplicate_object THEN
           ALTER ROLE becomuna_api_runtime PASSWORD '${PASSWORD}';
         END $$;
         GRANT becomuna_app TO becomuna_api_runtime;
         GRANT CONNECT ON DATABASE ${DATABASE} TO becomuna_api_runtime;`,
  );
  psql(
    DATABASE,
    '',
    fileURLToPath(
      new URL(
        '../../../../packages/database/schema/fixtures/api_foundation_seed.sql',
        import.meta.url,
      ),
    ),
  );
  // Mirror production: a platform_operator assignment pending acceptance.
  psql(
    DATABASE,
    `INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from)
     VALUES('${PENDING_ASSIGNMENT}','${OUTSIDER}',
       (SELECT id FROM roles WHERE code='platform_operator'),
       '${PLATFORM_SCOPE_REF}','infinity')`,
  );
}

async function listen(server: Server): Promise<number> {
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const address = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('Test server did not bind a TCP port.');
  }
  return address.port;
}

const counts = () =>
  scalar(
    `SELECT concat_ws(',',
       (SELECT count(*) FROM organizations WHERE id='${SHCU.organization.id}'),
       (SELECT count(*) FROM operations WHERE id='${SHCU.operation.id}'),
       (SELECT count(*) FROM sites WHERE id='${SHCU.site.id}'),
       (SELECT count(*) FROM brand_versions bv JOIN brands b ON b.id=bv.brand_id
         WHERE b.owner_id='${SHCU.organization.id}'),
       (SELECT count(*) FROM websites WHERE owner_id='${SHCU.organization.id}'),
       (SELECT count(*) FROM website_revisions r JOIN websites w ON w.id=r.website_id
         WHERE w.owner_id='${SHCU.organization.id}'),
       (SELECT count(*) FROM website_publications p JOIN websites w ON w.id=p.website_id
         WHERE w.owner_id='${SHCU.organization.id}' AND p.withdrawn_at IS NULL))`,
  );

void test(
  'SHCU production setup rehearsal through canonical APIs',
  {
    skip:
      process.env['BECOMUNA_DISPOSABLE'] === '1'
        ? false
        : 'disposable database not requested',
  },
  async () => {
    resetDatabase();
    const { publicKey, privateKey } = await generateKeyPair('RS256', {
      extractable: true,
    });
    const published: JWK = {
      ...(await exportJWK(publicKey)),
      alg: 'RS256',
      use: 'sig',
      kid: 'foundation-test',
    };
    const jwks = createServer((request, response) => {
      if (request.url === '/jwks') {
        response.setHeader('content-type', 'application/json');
        response.end(JSON.stringify({ keys: [published] }));
        return;
      }
      response.statusCode = 404;
      response.end();
    });
    const jwksPort = await listen(jwks);
    const database = createDatabase({
      connectionString: runtimeUrl,
      runtimeRole: 'becomuna_api_runtime',
      appRole: 'becomuna_app',
      databaseName: DATABASE,
      poolMax: 2,
      allowOidcReadiness: true,
    });
    const app = await createApp(
      loadConfig({
        NODE_ENV: 'test',
        HOST: '127.0.0.1',
        PORT: '3000',
        LOG_LEVEL: 'error',
        DATABASE_URL: runtimeUrl,
        DATABASE_NAME: DATABASE,
        DB_POOL_MAX: '2',
        OIDC_ISSUER: ISSUER,
        OIDC_AUDIENCE: AUDIENCE,
        OIDC_JWKS_URI: `http://127.0.0.1:${jwksPort}/jwks`,
      }),
      { database },
    );
    await app.listen({ host: '127.0.0.1', port: 0 });
    const bound = app.server.address();
    if (!bound || typeof bound === 'string') {
      throw new Error('API did not bind a TCP port.');
    }
    const credentials = credentialStore();
    const client = createBecomunaClient({
      baseUrl: `http://127.0.0.1:${bound.port}`,
      accessToken: credentials.accessToken,
    });
    const signIn = async (subject: string) => {
      const idToken = await new SignJWT({ sub: subject })
        .setProtectedHeader({ alg: 'RS256', kid: 'foundation-test' })
        .setIssuer(ISSUER)
        .setAudience(AUDIENCE)
        .setIssuedAt()
        .setExpirationTime('1h')
        .sign(privateKey);
      const created = await client.POST('/api/v1/auth/sessions', {
        body: { idToken },
      });
      assert.equal(created.response.status, 201, subject);
      credentials.replace(String(created.data?.credential));
    };
    const ids = { ...SHCU, ownerAssignmentId: PENDING_ASSIGNMENT };
    const document = loadSetupDocument();
    const lines: string[] = [];
    const log = (line: string) => lines.push(line);

    try {
      // A non-operator session cannot establish the institution.
      await signIn('teacher-a');
      await assert.rejects(
        runShcuSetup({
          client,
          dryRun: false,
          organizationEmail: 'office@shcu.test',
          ids: { ...ids, ownerAssignmentId: PENDING_ASSIGNMENT },
          document,
          log,
        }),
        /acceptRoleAssignment failed with HTTP (403|404)/,
      );
      assert.equal(counts(), '0,0,0,0,0,0,0');

      // Dry run issues no requests.
      const plan = await runShcuSetup({
        client: undefined,
        dryRun: true,
        organizationEmail: undefined,
        ids,
        document,
        log,
      });
      assert.equal(plan.organizationId, SHCU.organization.id);
      assert.equal(counts(), '0,0,0,0,0,0,0');

      await signIn('outsider');
      const drafted = await runShcuSetup({
        client,
        dryRun: false,
        organizationEmail: 'Office@SHCU.test',
        ids,
        document,
        log,
      });
      assert.equal(drafted.status, 'awaiting_independent_review');
      assert.equal(counts(), '1,1,1,1,1,1,0');
      assert.equal(
        scalar(
          `SELECT valid_from < 'infinity' FROM role_assignments
           WHERE id='${PENDING_ASSIGNMENT}'`,
        ),
        't',
      );
      assert.equal(
        scalar(
          `SELECT concat_ws('|',o.name,o.status,s.timezone,s.kind,op.kind)
           FROM organizations o JOIN operations op ON op.operator_id=o.id
           JOIN sites s ON s.id='${SHCU.site.id}'
           WHERE o.id='${SHCU.organization.id}'`,
        ),
        'South Hayward Community University|active|America/Los_Angeles|physical|community_learning',
      );

      // Review prerequisites the script does not fabricate: an evidence
      // document owned by SHCU and a second SHCU administrator. Seeded here
      // as in launch-workflows; production uses Files upload and staff
      // invitation through the product.
      psql(
        DATABASE,
        `INSERT INTO assets(id,owner_id,storage_key,mime_type,digest,rights_state)
           VALUES('${EVIDENCE.asset}','${SHCU.organization.id}',
             'shcu/rehearsal-review.pdf','application/pdf','${'0'.repeat(64)}','owned');
         INSERT INTO documents(id,owner_id,title,classification)
           VALUES('${EVIDENCE.document}','${SHCU.organization.id}',
             'Rehearsal website review','internal');
         INSERT INTO document_versions(id,document_id,revision,asset_id,digest)
           VALUES('${EVIDENCE.version}','${EVIDENCE.document}',1,
             '${EVIDENCE.asset}','${'0'.repeat(64)}');
         INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from)
           VALUES('${EVIDENCE.reviewerAssignment}','${REVIEWER}',
             (SELECT id FROM roles WHERE code='organization_administrator'),
             (SELECT id FROM entity_refs
               WHERE organization_id='${SHCU.organization.id}' AND kind='organization'),
             now());`,
      );
      const review = {
        client,
        websiteId: drafted.websiteId,
        revisionId: drafted.revisionId,
        evidenceVersionId: EVIDENCE.version,
        ids,
        document,
        log,
      };
      // The revision author cannot approve their own revision.
      await assert.rejects(
        approveShcuRevision(review),
        /approveWebsiteRevision failed with HTTP 404/,
      );
      await signIn('teacher-a');
      const approved = await approveShcuRevision(review);
      assert.equal(approved.state, 'approved');
      assert.deepEqual(await approveShcuRevision(review), approved);

      await signIn('outsider');
      const first = await runShcuSetup({
        client,
        dryRun: false,
        organizationEmail: 'office@shcu.test',
        ids,
        document,
        log,
      });
      assert.equal(first.status, 'published');
      assert.equal(first.websiteId, drafted.websiteId);
      assert.equal(first.revisionId, drafted.revisionId);
      assert.equal(counts(), '1,1,1,1,1,1,1');
      assert.equal(
        scalar(
          `SELECT r.content = '${JSON.stringify(document.content).replaceAll("'", "''")}'::jsonb
             AND r.state='published'
             AND r.template_version_id='${SHCU.templateVersionId}'
           FROM website_revisions r WHERE r.id='${first.revisionId}'`,
        ),
        't',
      );

      // Canonical readbacks as the owner.
      const settings = await client.GET(
        '/api/v1/organizations/{organizationId}/settings',
        {
          headers: { 'X-Becomuna-Organization': SHCU.organization.id },
          params: { path: { organizationId: SHCU.organization.id } },
        },
      );
      assert.deepEqual(settings.data, {
        email: 'office@shcu.test',
        timezone: 'America/Los_Angeles',
      });
      const route = await client.GET(
        '/api/v1/site-route-identities/{organizationSlug}/{siteSlug}',
        {
          headers: { 'X-Becomuna-Organization': SHCU.organization.id },
          params: {
            path: { organizationSlug: 'shcu', siteSlug: 'family-life-complex' },
          },
        },
      );
      assert.equal(route.data?.siteId, SHCU.site.id);
      const history = await client.GET(
        '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites/{websiteId}/publications',
        {
          headers: { 'X-Becomuna-Organization': SHCU.organization.id },
          params: {
            path: {
              organizationId: SHCU.organization.id,
              operationId: SHCU.operation.id,
              siteId: SHCU.site.id,
              websiteId: String(first.websiteId),
            },
            query: { limit: 10 },
          },
        },
      );
      assert.equal(history.response.status, 200);
      assert.equal(history.data?.items.length, 1);
      assert.equal(history.data?.items[0]?.revisionId, first.revisionId);
      assert.deepEqual(history.data?.items[0]?.content, document.content);
      assert.equal(
        history.data?.items[0]?.templateContract['code'],
        'adult-learning',
      );

      // A rerun reads back and replays without creating anything.
      const second = await runShcuSetup({
        client,
        dryRun: false,
        organizationEmail: 'office@shcu.test',
        ids,
        document,
        log,
      });
      assert.deepEqual(second, first);
      assert.equal(counts(), '1,1,1,1,1,1,1');
    } finally {
      process.stdout.write(`${lines.join('\n')}\n`);
      await app.close();
      await new Promise<void>((resolve, reject) => {
        jwks.close((error) => (error ? reject(error) : resolve()));
      });
    }
  },
);
