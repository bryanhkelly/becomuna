import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { exportJWK, generateKeyPair, SignJWT, type JWK } from 'jose';
import {
  becomunaError,
  createBecomunaClient,
  credentialStore,
  discoverWorkspace,
} from '../../../../packages/sdk/src/index.js';
import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config.js';
import { createR2Storage } from '../../src/modules/files/storage.js';

const DATABASE = 'becomuna_test_ws01';
const ISSUER = 'https://identity.test.becomuna.local';
const AUDIENCE = 'becomuna-api';
const PASSWORD = 'foundation-test';
const suppliedRuntimeUrl = process.env['BECOMUNA_RUNTIME_URL'];
const adminUrl = process.env['BECOMUNA_ADMIN_URL'];
const runtimeUrl = suppliedRuntimeUrl
  ? (() => {
      const url = new URL(suppliedRuntimeUrl);
      url.pathname = `/${DATABASE}`;
      return url.toString();
    })()
  : `postgresql://becomuna_api_runtime:${PASSWORD}@127.0.0.1:5432/${DATABASE}`;

const IDS = {
  harbor: 'f1000000-0000-4000-8000-000000000001',
  fields: 'f1000000-0000-4000-8000-000000000002',
  unrelated: 'f1000000-0000-4000-8000-000000000003',
  harborSite: 'f1000000-0000-4000-8000-000000000004',
  ada: 'f1000000-0000-4000-8000-000000000020',
  grace: 'f1000000-0000-4000-8000-000000000021',
  ruth: 'f1000000-0000-4000-8000-000000000022',
  nia: 'f1000000-0000-4000-8000-000000000029',
  una: 'f1000000-0000-4000-8000-00000000002a',
  sam: 'f1000000-0000-4000-8000-000000000026',
  uma: 'f1000000-0000-4000-8000-000000000027',
  niaAuthority: 'f1000000-0000-4000-8000-000000000055',
  delegated: 'f1000000-0000-4000-8000-0000000000b3',
  org: 'f2000000-0000-4000-8000-000000000001',
  operation: 'f2000000-0000-4000-8000-000000000002',
  site: 'f2000000-0000-4000-8000-000000000003',
  space: 'f2000000-0000-4000-8000-000000000004',
  teacherAssignment: 'f2000000-0000-4000-8000-000000000010',
  teacher: 'f2000000-0000-4000-8000-000000000011',
  teacherAccount: 'f2000000-0000-4000-8000-000000000012',
  teacherGrant: 'f2000000-0000-4000-8000-000000000013',
  teacherContact: 'f2000000-0000-4000-8000-000000000014',
  teacherIdentity: 'f2000000-0000-4000-8000-000000000015',
  registrarAssignment: 'f2000000-0000-4000-8000-000000000016',
  registrar: 'f2000000-0000-4000-8000-000000000017',
  registrarAccount: 'f2000000-0000-4000-8000-000000000018',
  registrarGrant: 'f2000000-0000-4000-8000-000000000019',
  registrarContact: 'f2000000-0000-4000-8000-00000000001a',
  registrarIdentity: 'f2000000-0000-4000-8000-00000000001b',
  network: 'f2000000-0000-4000-8000-000000000020',
  membership: 'f2000000-0000-4000-8000-000000000021',
  affiliation: 'f2000000-0000-4000-8000-000000000022',
  tag: 'f2000000-0000-4000-8000-000000000023',
  entityTag: 'f2000000-0000-4000-8000-000000000024',
  choice: 'f2000000-0000-4000-8000-000000000025',
  crossAssignment: 'f2000000-0000-4000-8000-000000000026',
  operationB: 'f2000000-0000-4000-8000-000000000030',
  siteB: 'f2000000-0000-4000-8000-000000000031',
  eastRegistrarAssignment: 'f2000000-0000-4000-8000-000000000032',
  eastRegistrar: 'f2000000-0000-4000-8000-000000000033',
  eastRegistrarAccount: 'f2000000-0000-4000-8000-000000000034',
  eastRegistrarGrant: 'f2000000-0000-4000-8000-000000000035',
  eastRegistrarContact: 'f2000000-0000-4000-8000-000000000036',
  eastRegistrarIdentity: 'f2000000-0000-4000-8000-000000000037',
  siteLeaderAssignment: 'f2000000-0000-4000-8000-000000000038',
  siteLeader: 'f2000000-0000-4000-8000-000000000039',
  siteLeaderAccount: 'f2000000-0000-4000-8000-00000000003a',
  siteLeaderGrant: 'f2000000-0000-4000-8000-00000000003b',
  siteLeaderContact: 'f2000000-0000-4000-8000-00000000003c',
  siteLeaderIdentity: 'f2000000-0000-4000-8000-00000000003d',
  learnerAssignment: 'f2000000-0000-4000-8000-000000000040',
  learner: 'f2000000-0000-4000-8000-000000000041',
  learnerAccount: 'f2000000-0000-4000-8000-000000000042',
  learnerGrant: 'f2000000-0000-4000-8000-000000000043',
  learnerContact: 'f2000000-0000-4000-8000-000000000044',
  guardianAssignment: 'f2000000-0000-4000-8000-000000000046',
  guardian: 'f2000000-0000-4000-8000-000000000047',
  guardianAccount: 'f2000000-0000-4000-8000-000000000048',
  guardianGrant: 'f2000000-0000-4000-8000-000000000049',
  guardianContact: 'f2000000-0000-4000-8000-00000000004a',
  guardianAuthority: 'f2000000-0000-4000-8000-00000000004c',
  profile: 'f2000000-0000-4000-8000-00000000004d',
  facilitatorAssignment: 'f2000000-0000-4000-8000-000000000050',
  facilitator: 'f2000000-0000-4000-8000-000000000051',
  facilitatorAccount: 'f2000000-0000-4000-8000-000000000052',
  facilitatorGrant: 'f2000000-0000-4000-8000-000000000053',
  facilitatorContact: 'f2000000-0000-4000-8000-000000000054',
  partnerAssignment: 'f2000000-0000-4000-8000-000000000056',
  partner: 'f2000000-0000-4000-8000-000000000057',
  partnerAccount: 'f2000000-0000-4000-8000-000000000058',
  partnerGrant: 'f2000000-0000-4000-8000-000000000059',
  partnerContact: 'f2000000-0000-4000-8000-00000000005a',
  classRef: 'f2000000-0000-4000-8000-000000000061',
  classTeacherAssignment: 'f2000000-0000-4000-8000-000000000062',
  classTeacher: 'f2000000-0000-4000-8000-000000000063',
  classTeacherAccount: 'f2000000-0000-4000-8000-000000000064',
  classTeacherGrant: 'f2000000-0000-4000-8000-000000000065',
  classTeacherContact: 'f2000000-0000-4000-8000-000000000066',
  harborClass: 'f1000000-0000-4000-8000-000000000030',
  lifecycleOrganization: 'f2000000-0000-4000-8000-000000000080',
  lifecycleOperation: 'f2000000-0000-4000-8000-000000000081',
  lifecycleSite: 'f2000000-0000-4000-8000-000000000082',
  independentSite: 'f2000000-0000-4000-8000-000000000083',
  closeEvent: 'f2000000-0000-4000-8000-000000000084',
  reopenEvent: 'f2000000-0000-4000-8000-000000000085',
  invalidCloseEvent: 'f2000000-0000-4000-8000-000000000086',
  invalidReopenEvent: 'f2000000-0000-4000-8000-000000000087',
  staleCloseEvent: 'f2000000-0000-4000-8000-000000000088',
  deniedCloseEvent: 'f2000000-0000-4000-8000-000000000089',
  occupiedCloseEvent: 'f2000000-0000-4000-8000-00000000008a',
  scopedReaderAssignment: 'f2000000-0000-4000-8000-00000000008b',
  scopedReader: 'f2000000-0000-4000-8000-00000000008c',
  scopedReaderAccount: 'f2000000-0000-4000-8000-00000000008d',
  scopedReaderGrant: 'f2000000-0000-4000-8000-00000000008e',
  scopedReaderContact: 'f2000000-0000-4000-8000-00000000008f',
  scopedReaderIdentity: 'f2000000-0000-4000-8000-000000000090',
  scopedDeniedCloseEvent: 'f2000000-0000-4000-8000-000000000092',
} as const;

function assertDisposable(name: string): void {
  if (
    name === 'becomuna_v1' ||
    name === 'becomuna_dev' ||
    name === 'becomuna_integration' ||
    !name.startsWith('becomuna_test_')
  ) {
    throw new Error(`Refusing to use database ${name}.`);
  }
  if (process.env['BECOMUNA_DISPOSABLE'] !== '1') {
    throw new Error('BECOMUNA_DISPOSABLE=1 is required.');
  }
}

function psql(database: string, sql: string, file?: string): string {
  if (database !== 'postgres') {
    assertDisposable(database);
  }
  const command = file ? ['-f', file] : ['-At', '-c', sql];
  const prefix = ['-v', 'ON_ERROR_STOP=1', '-X'];
  if (process.env['BECOMUNA_ADMIN_URL']) {
    const url = new URL(process.env['BECOMUNA_ADMIN_URL']);
    url.pathname = `/${database}`;
    return execFileSync('psql', [...prefix, '-d', url.toString(), ...command], {
      encoding: 'utf8',
    }).replaceAll('\r\n', '\n');
  }
  return execFileSync(
    'sudo',
    ['-u', 'postgres', 'psql', ...prefix, '-d', database, ...command],
    { encoding: 'utf8' },
  ).replaceAll('\r\n', '\n');
}

function resetDatabase(): void {
  assertDisposable(DATABASE);
  if (suppliedRuntimeUrl && !adminUrl) {
    throw new Error('An explicit admin URL is required with a runtime URL.');
  }
  if (
    adminUrl &&
    !['localhost', '127.0.0.1', '[::1]'].includes(new URL(adminUrl).hostname) &&
    !suppliedRuntimeUrl
  ) {
    throw new Error('Remote verification requires an existing runtime URL.');
  }
  psql('postgres', `DROP DATABASE IF EXISTS ${DATABASE} WITH (FORCE)`);
  psql('postgres', `CREATE DATABASE ${DATABASE}`);
  const seed = fileURLToPath(
    new URL(
      '../../../../packages/database/schema/fixtures/api_foundation_seed.sql',
      import.meta.url,
    ),
  );
  const migrationUrl = process.env['BECOMUNA_ADMIN_URL']
    ? new URL(process.env['BECOMUNA_ADMIN_URL'])
    : new URL(`postgresql:///${DATABASE}`);
  if (process.env['BECOMUNA_ADMIN_URL']) {
    migrationUrl.pathname = `/${DATABASE}`;
  }
  execFileSync(process.execPath, ['scripts/db-migrate.mjs'], {
    cwd: fileURLToPath(new URL('../../../../', import.meta.url)),
    env: {
      ...process.env,
      MIGRATION_DATABASE_URL: migrationUrl.toString(),
      BECOMUNA_ALLOW_DATABASE_MIGRATION: '1',
    },
    stdio: 'inherit',
  });
  const runtimeSql = suppliedRuntimeUrl
    ? `GRANT CONNECT ON DATABASE ${DATABASE} TO becomuna_api_runtime;`
    : `DO $$ BEGIN
       CREATE ROLE becomuna_api_runtime LOGIN PASSWORD '${PASSWORD}'
         NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT;
     EXCEPTION WHEN duplicate_object THEN
       ALTER ROLE becomuna_api_runtime PASSWORD '${PASSWORD}';
     END $$;
     GRANT becomuna_app TO becomuna_api_runtime;
     GRANT CONNECT ON DATABASE ${DATABASE} TO becomuna_api_runtime;`;
  psql(DATABASE, runtimeSql);
  psql(DATABASE, '', seed);
  const nativeSeed = fileURLToPath(
    new URL('./fixtures/native_access_candidate.sql', import.meta.url),
  );
  psql(DATABASE, '', nativeSeed);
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

function text(value: unknown, key: string): string {
  if (!value || typeof value !== 'object') {
    throw new Error(`Missing ${key}`);
  }
  const item = (value as { [key: string]: unknown })[key];
  if (typeof item === 'string' || typeof item === 'number') {
    return String(item);
  }
  throw new Error(`Missing ${key}`);
}

if (
  process.env['CI'] === 'true' &&
  process.env['BECOMUNA_DISPOSABLE'] !== '1'
) {
  throw new Error('CI must run the disposable API integration suite.');
}

void test(
  'WS-01 organization, role, network, tag, and guardian journeys',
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
    const jwk = await exportJWK(publicKey);
    const published: JWK = {
      ...jwk,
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
    const curriculumBytes = Buffer.from('Synthetic evidence practice guide');
    const curriculumDigest = createHash('sha256')
      .update(curriculumBytes)
      .digest('hex');
    let fixtureUploadBytes = curriculumBytes;
    const fileStorage = createR2Storage(
      {
        accountId: 'a'.repeat(32),
        bucket: 'test-private',
        accessKeyId: 'test-key',
        secretAccessKey: 'test-secret',
        namespace: 'isolated-test',
      },
      () =>
        Promise.resolve(
          new Response(new Uint8Array(fixtureUploadBytes), {
            headers: {
              'Content-Length': String(fixtureUploadBytes.length),
              'Content-Type': 'application/pdf',
            },
          }),
        ),
    );
    const mailbox = new Map<string, string>();
    const app = await createApp(
      loadConfig({
        NODE_ENV: 'test',
        HOST: '127.0.0.1',
        PORT: '3000',
        LOG_LEVEL: 'fatal',
        DATABASE_URL: runtimeUrl,
        DATABASE_NAME: DATABASE,
        DB_POOL_MAX: '2',
        OIDC_ISSUER: ISSUER,
        OIDC_AUDIENCE: AUDIENCE,
        OIDC_JWKS_URI: `http://127.0.0.1:${jwksPort}/jwks`,
      }),
      {
        accountEmail: {
          from: 'access@example.test',
          key: randomUUID(),
          provider: {
            send(message) {
              const code = message.text.match(/\b[0-9]{8}\b/)?.[0];
              if (code) mailbox.set(message.deliveryId, code);
              return Promise.resolve({ state: 'accepted' });
            },
          },
        },
        fileStorage,
        fileScanner: {
          scan: (object) =>
            Promise.resolve({
              provider: 'fixture-scanner',
              reference: 'fixture-permanent-curriculum-receipt',
              sha256: object.sha256,
              verdict: 'clean',
            }),
        },
      },
    );
    await app.listen({ host: '127.0.0.1', port: 0 });
    const bound = app.server.address();
    if (!bound || typeof bound === 'string') {
      throw new Error('API did not bind a TCP port.');
    }
    const credentials = credentialStore();
    const clientOptions = {
      baseUrl: `http://127.0.0.1:${bound.port}`,
      accessToken: credentials.accessToken,
    };
    const client = createBecomunaClient(clientOptions);
    const sign = (subject: string) =>
      new SignJWT({ sub: subject })
        .setProtectedHeader({ alg: 'RS256', kid: 'foundation-test' })
        .setIssuer(ISSUER)
        .setAudience(AUDIENCE)
        .setIssuedAt()
        .setExpirationTime('1h')
        .sign(privateKey);
    const signIn = async (subject: string, organizationId?: string) => {
      const created = await client.POST('/api/v1/auth/sessions', {
        body: { idToken: await sign(subject) },
        ...(organizationId
          ? { headers: { 'X-Becomuna-Organization': organizationId } }
          : {}),
      });
      assert.equal(created.response.status, 201, subject);
      credentials.replace(created.data?.credential ?? '');
      return created.data;
    };
    const provisionIdentity = async (input: {
      organizationId: string;
      personId: string;
      identityId: string;
      subject: string;
      email?: string;
      emailVerified?: boolean | 'absent';
    }) => {
      const claims: Record<string, string | boolean> = { sub: input.subject };
      if (input.email) {
        claims['email'] = input.email;
        if (input.emailVerified === false) {
          claims['email_verified'] = false;
        } else if (input.emailVerified !== 'absent') {
          claims['email_verified'] = true;
        }
      }
      const idToken = await new SignJWT(claims)
        .setProtectedHeader({ alg: 'RS256', kid: 'foundation-test' })
        .setIssuer(ISSUER)
        .setAudience(AUDIENCE)
        .setIssuedAt()
        .setExpirationTime('1h')
        .sign(privateKey);
      return client.POST(
        '/api/v1/organizations/{organizationId}/identity-bindings',
        {
          params: { path: { organizationId: input.organizationId } },
          headers: { 'X-Becomuna-Organization': input.organizationId },
          body: {
            id: input.identityId,
            personId: input.personId,
            idToken,
          },
        },
      );
    };

    try {
      await test('WS01-02 workspace selection rejects a forged organization', async () => {
        const grace = await signIn('teacher-a');
        assert.equal(grace?.personId, IDS.grace);
        assert.equal(text(grace?.workspace, 'state'), 'selection_required');
        const harbor = await client.GET('/api/v1/auth/sessions/current', {
          headers: { 'X-Becomuna-Organization': IDS.harbor },
        });
        assert.equal(harbor.response.status, 200);
        assert.equal(
          text(harbor.data?.workspace, 'organizationId'),
          IDS.harbor,
        );
        const fields = await client.GET('/api/v1/auth/sessions/current', {
          headers: { 'X-Becomuna-Organization': IDS.fields },
        });
        assert.equal(
          text(fields.data?.workspace, 'organizationId'),
          IDS.fields,
        );
        assert.equal(text(fields.data?.actor, 'personId'), IDS.grace);
        const forged = await client.GET('/api/v1/auth/sessions/current', {
          headers: { 'X-Becomuna-Organization': IDS.unrelated },
        });
        assert.equal(forged.response.status, 404);
        assert.equal(becomunaError(forged.error)?.code, 'not_found');
      });

      await test('WS01-01 administrator provisions, accepts, and revokes staff', async () => {
        await signIn('staff-a', IDS.harbor);
        const created = await client.POST('/api/v1/organizations', {
          body: {
            id: IDS.org,
            name: 'North Studio',
            legalName: 'North Studio',
          },
          headers: { 'Idempotency-Key': IDS.org },
        });
        assert.equal(
          created.response.status,
          201,
          JSON.stringify(created.error),
        );
        assert.equal(text(created.data, 'status'), 'active');
        const entityRefId = text(created.data, 'entityRefId');
        assert.match(entityRefId, /^[0-9a-f-]{36}$/);
        const replay = await client.POST('/api/v1/organizations', {
          body: {
            id: IDS.org,
            name: 'North Studio',
            legalName: 'North Studio',
          },
          headers: { 'Idempotency-Key': IDS.org },
        });
        assert.equal(replay.response.status, 201);
        assert.equal(text(replay.data, 'entityRefId'), entityRefId);
        const conflict = await client.POST('/api/v1/organizations', {
          body: {
            id: IDS.org,
            name: 'Other Studio',
            legalName: 'North Studio',
          },
        });
        assert.equal(conflict.response.status, 409);
        assert.equal(becomunaError(conflict.error)?.code, 'conflict');
        assert.equal(
          psql(
            DATABASE,
            `SELECT count(*) FROM organizations WHERE id = '${IDS.org}'`,
          ).trim(),
          '1',
        );

        const operation = await client.POST(
          '/api/v1/organizations/{organizationId}/operations',
          {
            params: { path: { organizationId: IDS.org } },
            body: {
              id: IDS.operation,
              name: 'North Learning',
              kind: 'community_learning',
            },
          },
        );
        assert.equal(operation.response.status, 201);
        assert.equal(text(operation.data, 'organizationId'), IDS.org);
        const site = await client.POST(
          '/api/v1/organizations/{organizationId}/sites',
          {
            params: { path: { organizationId: IDS.org } },
            body: {
              id: IDS.site,
              operationId: IDS.operation,
              name: 'North Hall',
              kind: 'physical',
              timezone: 'America/Los_Angeles',
            },
          },
        );
        assert.equal(site.response.status, 201);
        assert.equal(text(site.data, 'timezone'), 'America/Los_Angeles');
        // A room needs the site's physical address.
        const sitePath = { organizationId: IDS.org, siteId: IDS.site };
        const roomless = await client.POST(
          '/api/v1/organizations/{organizationId}/spaces',
          {
            params: { path: { organizationId: IDS.org } },
            body: {
              id: randomUUID(),
              siteId: IDS.site,
              name: 'Room 0',
              kind: 'classroom',
            },
          },
        );
        assert.equal(roomless.response.status, 422);
        const siteProfile = await client.GET(
          '/api/v1/organizations/{organizationId}/sites/{siteId}/profile',
          { params: { path: sitePath } },
        );
        assert.ok(siteProfile.data);
        const located = await client.POST(
          '/api/v1/organizations/{organizationId}/sites/{siteId}/setup-details',
          {
            params: { path: sitePath },
            body: {
              id: randomUUID(),
              expected: {
                siteId: siteProfile.data.siteId,
                organizationId: siteProfile.data.organizationId,
                profileRevision: siteProfile.data.profileRevision,
                status: siteProfile.data.status,
              },
              delivery: 'in_person',
              address: {
                line1: '1 North Street',
                city: 'Oakland',
                country: 'US',
              },
              mailingAddress: null,
              description: null,
              communityServed: null,
              contactEmail: null,
              contactPhone: null,
              websiteUrl: null,
            },
          },
        );
        assert.equal(located.response.status, 200);
        const space = await client.POST(
          '/api/v1/organizations/{organizationId}/spaces',
          {
            params: { path: { organizationId: IDS.org } },
            body: {
              id: IDS.space,
              siteId: IDS.site,
              name: 'Room 1',
              kind: 'classroom',
              capacity: 24,
            },
          },
        );
        assert.equal(space.response.status, 201);
        const spaces = await client.GET(
          '/api/v1/organizations/{organizationId}/spaces',
          {
            params: { path: { organizationId: IDS.org }, query: { limit: 1 } },
          },
        );
        assert.equal(spaces.response.status, 200);
        assert.deepEqual(spaces.data?.items, [space.data]);
        assert.equal(spaces.data?.nextCursor, null);
        const forgedSpaces = await client.GET(
          '/api/v1/organizations/{organizationId}/spaces',
          {
            headers: { 'X-Becomuna-Organization': IDS.unrelated },
            params: { path: { organizationId: IDS.org } },
          },
        );
        assert.equal(forgedSpaces.response.status, 404);
        await signIn('teacher-a', IDS.harbor);
        const foreignSpaces = await client.GET(
          '/api/v1/organizations/{organizationId}/spaces',
          { params: { path: { organizationId: IDS.org } } },
        );
        assert.equal(foreignSpaces.response.status, 404);
        await signIn('staff-a', IDS.org);

        const invite = await client.POST(
          '/api/v1/organizations/{organizationId}/invitations',
          {
            params: { path: { organizationId: IDS.org } },
            body: {
              assignmentId: IDS.teacherAssignment,
              personId: IDS.teacher,
              accountId: IDS.teacherAccount,
              grantId: IDS.teacherGrant,
              contactId: IDS.teacherContact,
              givenName: 'Tess',
              familyName: 'Teacher',
              email: 'tess.teacher@example.test',
              roleCode: 'teacher',
              scopeKind: 'operation',
              scopeId: IDS.operation,
            },
          },
        );
        assert.equal(invite.response.status, 201);
        assert.equal(text(invite.data, 'state'), 'pending');
        const registrar = await client.POST(
          '/api/v1/organizations/{organizationId}/invitations',
          {
            params: { path: { organizationId: IDS.org } },
            body: {
              assignmentId: IDS.registrarAssignment,
              personId: IDS.registrar,
              accountId: IDS.registrarAccount,
              grantId: IDS.registrarGrant,
              contactId: IDS.registrarContact,
              givenName: 'Reg',
              familyName: 'Registrar',
              email: 'reg.registrar@example.test',
              roleCode: 'registrar',
              scopeKind: 'operation',
              scopeId: IDS.operation,
            },
          },
        );
        assert.equal(registrar.response.status, 201);
        const pendingHidden = await client.GET(
          '/api/v1/organizations/{organizationId}/people',
          { params: { path: { organizationId: IDS.org } } },
        );
        assert.equal(
          pendingHidden.data?.items.some(
            (row) => text(row, 'personId') === IDS.teacher,
          ),
          false,
        );
        const binding = await provisionIdentity({
          organizationId: IDS.org,
          personId: IDS.teacher,
          identityId: IDS.teacherIdentity,
          subject: 'teacher-invited',
          email: 'tess.teacher@example.test',
        });
        assert.equal(binding.response.status, 201);
        assert.equal(text(binding.data, 'accountStatus'), 'active');
        assert.equal(binding.data && 'subject' in binding.data, false);
        assert.equal(
          psql(
            DATABASE,
            `SELECT verified_at IS NOT NULL FROM person_contacts WHERE id = '${IDS.teacherContact}'`,
          ).trim(),
          't',
        );
        await provisionIdentity({
          organizationId: IDS.org,
          personId: IDS.registrar,
          identityId: IDS.registrarIdentity,
          subject: 'registrar-invited',
        });

        const teacher = await signIn('teacher-invited');
        assert.equal(teacher?.personId, IDS.teacher);
        assert.equal(text(teacher?.workspace, 'state'), 'none');
        const accepted = await client.POST(
          '/api/v1/role-assignments/{assignmentId}/acceptance',
          { params: { path: { assignmentId: IDS.teacherAssignment } } },
        );
        assert.equal(accepted.response.status, 200);
        assert.equal(text(accepted.data, 'state'), 'active');
        const teacherSession = await client.GET(
          '/api/v1/auth/sessions/current',
          {
            headers: { 'X-Becomuna-Organization': IDS.org },
          },
        );
        assert.equal(
          text(teacherSession.data?.workspace, 'organizationId'),
          IDS.org,
        );
        const teacherPeople = await client.GET(
          '/api/v1/organizations/{organizationId}/people',
          { params: { path: { organizationId: IDS.org } } },
        );
        assert.equal(teacherPeople.response.status, 404);

        await signIn('registrar-invited');
        const registrarAccepted = await client.POST(
          '/api/v1/role-assignments/{assignmentId}/acceptance',
          { params: { path: { assignmentId: IDS.registrarAssignment } } },
        );
        assert.equal(registrarAccepted.response.status, 200);
        assert.equal(
          psql(
            DATABASE,
            `SELECT verified_at IS NULL FROM person_contacts WHERE id = '${IDS.registrarContact}'`,
          ).trim(),
          't',
        );
        const directory = await client.GET(
          '/api/v1/organizations/{organizationId}/people',
          { params: { path: { organizationId: IDS.org } } },
        );
        assert.equal(directory.response.status, 200);
        const people = (directory.data?.items ?? []).map((row) =>
          text(row, 'personId'),
        );
        assert.equal(people.includes(IDS.teacher), true);
        assert.equal(people.includes(IDS.registrar), true);
        assert.equal(people.includes(IDS.ada), false);

        await signIn('teacher-b');
        const denied = await client.GET(
          '/api/v1/organizations/{organizationId}',
          { params: { path: { organizationId: IDS.org } } },
        );
        assert.equal(denied.response.status, 404);
        const deniedInvite = await client.POST(
          '/api/v1/organizations/{organizationId}/invitations',
          {
            params: { path: { organizationId: IDS.org } },
            body: {
              assignmentId: 'f2000000-0000-4000-8000-000000000099',
              personId: 'f2000000-0000-4000-8000-000000000098',
              accountId: 'f2000000-0000-4000-8000-000000000097',
              grantId: 'f2000000-0000-4000-8000-000000000096',
              contactId: 'f2000000-0000-4000-8000-000000000095',
              givenName: 'No',
              familyName: 'Access',
              email: 'no.access@example.test',
              roleCode: 'teacher',
              scopeKind: 'operation',
              scopeId: IDS.operation,
            },
          },
        );
        assert.equal(deniedInvite.response.status, 404);
        assert.equal(
          psql(
            DATABASE,
            `SELECT count(*) FROM persons WHERE id = 'f2000000-0000-4000-8000-000000000098'`,
          ).trim(),
          '0',
        );

        await signIn('staff-a');
        // Historical directory rows must not hide a later active assignment.
        psql(
          DATABASE,
          `INSERT INTO role_assignments
             (id, person_id, role_id, scope_id, valid_from, revoked_at)
           SELECT ('00000000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid,
                  ra.person_id, ra.role_id, ra.scope_id,
                  now() - interval '1 day', now()
           FROM role_assignments ra CROSS JOIN generate_series(1, 100) i
           WHERE ra.id = '${IDS.teacherAssignment}'`,
        );
        const firstPage = await client.GET(
          '/api/v1/organizations/{organizationId}/role-assignments',
          {
            params: {
              path: { organizationId: IDS.org },
              query: { limit: 99 },
            },
          },
        );
        assert.equal(firstPage.response.status, 200);
        assert.equal(firstPage.data?.items.length, 99);
        assert.ok(firstPage.data?.nextCursor);
        assert.equal(
          firstPage.data?.items.some(
            (row) => text(row, 'assignmentId') === IDS.teacherAssignment,
          ),
          false,
        );
        const secondPage = await client.GET(
          '/api/v1/organizations/{organizationId}/role-assignments',
          {
            params: {
              path: { organizationId: IDS.org },
              query: { limit: 99, cursor: firstPage.data.nextCursor },
            },
          },
        );
        assert.equal(secondPage.response.status, 200);
        const firstIds = new Set(
          firstPage.data?.items.map((row) => text(row, 'assignmentId')),
        );
        assert.ok(
          secondPage.data?.items.every(
            (row) => !firstIds.has(text(row, 'assignmentId')),
          ),
        );
        assert.ok(
          secondPage.data?.items.some(
            (row) => text(row, 'assignmentId') === IDS.teacherAssignment,
          ),
        );
        const wrongOrganization = await client.POST(
          '/api/v1/role-assignments/{assignmentId}/revocation',
          {
            params: { path: { assignmentId: IDS.teacherAssignment } },
            headers: { 'X-Becomuna-Organization': IDS.harbor },
          },
        );
        assert.equal(wrongOrganization.response.status, 404);
        assert.equal(
          psql(
            DATABASE,
            `SELECT revoked_at IS NULL FROM role_assignments WHERE id = '${IDS.teacherAssignment}'`,
          ).trim(),
          't',
        );
        const revoked = await client.POST(
          '/api/v1/role-assignments/{assignmentId}/revocation',
          {
            params: { path: { assignmentId: IDS.teacherAssignment } },
            headers: { 'X-Becomuna-Organization': IDS.org },
          },
        );
        assert.equal(revoked.response.status, 200);
        const revocationReplay = await client.POST(
          '/api/v1/role-assignments/{assignmentId}/revocation',
          {
            params: { path: { assignmentId: IDS.teacherAssignment } },
            headers: { 'X-Becomuna-Organization': IDS.org },
          },
        );
        assert.equal(revocationReplay.response.status, 200);
        assert.deepEqual(revocationReplay.data, revoked.data);
        psql(
          DATABASE,
          `DELETE FROM role_assignments
           WHERE id BETWEEN '00000000-0000-4000-8000-000000000001'
                        AND '00000000-0000-4000-8000-000000000100'`,
        );
        assert.equal(text(revoked.data, 'state'), 'revoked');
        assert.equal(
          psql(
            DATABASE,
            `SELECT revoked_at IS NOT NULL FROM role_assignments WHERE id = '${IDS.teacherAssignment}'`,
          ).trim(),
          't',
        );
        await signIn('teacher-invited');
        const afterRevoke = await client.GET(
          '/api/v1/organizations/{organizationId}/people',
          {
            params: { path: { organizationId: IDS.org } },
            headers: { 'X-Becomuna-Organization': IDS.org },
          },
        );
        assert.equal(afterRevoke.response.status, 404);
      });

      await test('WS01-04 network affiliation does not grant access and tags do not either', async () => {
        await signIn('staff-a');
        const before = psql(
          DATABASE,
          'SELECT count(*) FROM role_assignments',
        ).trim();
        const network = await client.POST(
          '/api/v1/organizations/{organizationId}/networks',
          {
            params: { path: { organizationId: IDS.org } },
            body: { id: IDS.network, name: 'North Network' },
          },
        );
        assert.equal(network.response.status, 201);
        assert.match(text(network.data, 'entityRefId'), /^[0-9a-f-]{36}$/);
        const membership = await client.POST('/api/v1/affiliations', {
          body: {
            id: IDS.membership,
            typeCode: 'member_of',
            sourceOrganizationId: IDS.org,
            targetKind: 'network',
            targetId: IDS.network,
          },
        });
        assert.equal(membership.response.status, 201);
        assert.equal(text(membership.data, 'state'), 'proposed');
        const acceptedMembership = await client.POST(
          '/api/v1/affiliations/{relationshipId}/acceptance',
          { params: { path: { relationshipId: IDS.membership } } },
        );
        assert.equal(acceptedMembership.response.status, 200);
        assert.equal(text(acceptedMembership.data, 'state'), 'accepted');
        assert.equal(text(acceptedMembership.data, 'acceptedBy'), IDS.sam);

        const proposed = await client.POST('/api/v1/affiliations', {
          body: {
            id: IDS.affiliation,
            typeCode: 'affiliated_with',
            sourceOrganizationId: IDS.org,
            targetKind: 'organization',
            targetId: IDS.fields,
          },
        });
        assert.equal(proposed.response.status, 201);
        await signIn('outsider');
        const fieldsAccept = await client.POST(
          '/api/v1/affiliations/{relationshipId}/acceptance',
          { params: { path: { relationshipId: IDS.affiliation } } },
        );
        assert.equal(fieldsAccept.response.status, 200);
        assert.equal(text(fieldsAccept.data, 'acceptedBy'), IDS.uma);
        const fieldsPeople = await client.GET(
          '/api/v1/organizations/{organizationId}/people',
          { params: { path: { organizationId: IDS.fields } } },
        );
        assert.equal(fieldsPeople.response.status, 200);
        const harborPeople = await client.GET(
          '/api/v1/organizations/{organizationId}/people',
          { params: { path: { organizationId: IDS.harbor } } },
        );
        assert.equal(harborPeople.response.status, 404);

        await signIn('staff-a');
        const tag = await client.POST(
          '/api/v1/organizations/{organizationId}/tags',
          {
            params: { path: { organizationId: IDS.org } },
            body: { id: IDS.tag, label: 'studio' },
          },
        );
        assert.equal(tag.response.status, 201);
        const assigned = await client.POST(
          '/api/v1/organizations/{organizationId}/tag-assignments',
          {
            params: { path: { organizationId: IDS.org } },
            body: {
              id: IDS.entityTag,
              tagId: IDS.tag,
              kind: 'site',
              entityId: IDS.site,
            },
          },
        );
        assert.equal(assigned.response.status, 201);
        assert.equal(text(assigned.data, 'entityKind'), 'site');
        const filtered = await client.GET(
          '/api/v1/organizations/{organizationId}/records',
          {
            params: {
              path: { organizationId: IDS.org },
              query: { tagId: IDS.tag },
            },
          },
        );
        assert.equal(filtered.response.status, 200);
        assert.deepEqual(
          (filtered.data?.items ?? []).map((row) => text(row, 'entityId')),
          [IDS.site],
        );
        assert.equal(
          psql(DATABASE, 'SELECT count(*) FROM role_assignments').trim(),
          before,
        );
        const removed = await client.DELETE(
          '/api/v1/organizations/{organizationId}/tag-assignments/{entityTagId}',
          {
            params: {
              path: { organizationId: IDS.org, entityTagId: IDS.entityTag },
            },
          },
        );
        assert.equal(removed.response.status, 200);
        const afterRemoval = await client.GET(
          '/api/v1/organizations/{organizationId}/records',
          {
            params: {
              path: { organizationId: IDS.org },
              query: { tagId: IDS.tag },
            },
          },
        );
        assert.equal(afterRemoval.data?.items.length, 0);

        await signIn('teacher-b');
        const tagDenied = await client.GET(
          '/api/v1/organizations/{organizationId}/records',
          {
            params: {
              path: { organizationId: IDS.org },
              query: { tagId: IDS.tag },
            },
          },
        );
        assert.equal(tagDenied.response.status, 404);
      });

      await test('WS01-02 explicit cross-organization grant is revocable', async () => {
        await signIn('outsider');
        const grant = await client.POST(
          '/api/v1/organizations/{organizationId}/role-assignments',
          {
            params: { path: { organizationId: IDS.fields } },
            body: {
              assignmentId: IDS.crossAssignment,
              personId: IDS.sam,
              roleCode: 'organization_administrator',
              scopeKind: 'organization',
              scopeId: IDS.fields,
            },
          },
        );
        assert.equal(grant.response.status, 201);
        assert.equal(text(grant.data, 'state'), 'active');
        await signIn('staff-a');
        const fields = await client.GET(
          '/api/v1/organizations/{organizationId}/people',
          {
            params: { path: { organizationId: IDS.fields } },
            headers: { 'X-Becomuna-Organization': IDS.fields },
          },
        );
        assert.equal(fields.response.status, 200);
        assert.equal(
          (fields.data?.items ?? []).some(
            (row) => text(row, 'personId') === IDS.uma,
          ),
          true,
        );
        const harborOnly = await client.GET(
          '/api/v1/organizations/{organizationId}/people',
          {
            params: { path: { organizationId: IDS.harbor } },
            headers: { 'X-Becomuna-Organization': IDS.fields },
          },
        );
        assert.equal(harborOnly.response.status, 404);
        await signIn('outsider');
        const revoked = await client.POST(
          '/api/v1/role-assignments/{assignmentId}/revocation',
          { params: { path: { assignmentId: IDS.crossAssignment } } },
        );
        assert.equal(revoked.response.status, 200);
        await signIn('staff-a');
        const denied = await client.GET(
          '/api/v1/organizations/{organizationId}/people',
          { params: { path: { organizationId: IDS.fields } } },
        );
        assert.equal(denied.response.status, 404);
      });

      await test('WS01-03 guardian authority stays purpose-bound and revocable', async () => {
        const ruth = await signIn('guardian-a');
        assert.equal(ruth?.personId, IDS.ruth);
        const dependents = await client.GET('/api/v1/guardian-authorities');
        assert.equal(dependents.response.status, 200);
        const ids = (dependents.data?.items ?? []).map((row) =>
          text(row, 'personId'),
        );
        assert.deepEqual(ids.sort(), [IDS.ada, IDS.nia, IDS.una].sort());
        const nia = (dependents.data?.items ?? []).find(
          (row) => text(row, 'personId') === IDS.nia,
        );
        assert.equal(text(nia, 'verifiedBy'), IDS.grace);
        const scope =
          nia && typeof nia === 'object'
            ? (nia as Record<string, unknown>)['scope']
            : null;
        assert.equal(JSON.stringify(scope), '{"learning":true}');
        const workspace = await client.GET('/api/v1/workspaces/me');
        assert.equal(workspace.response.status, 200);
        assert.deepEqual(
          workspace.data?.sections.dependents?.find(
            (item) => item.details.personId === IDS.nia,
          )?.details.scope,
          { learning: true },
        );
        const una = (dependents.data?.items ?? []).find(
          (row) => text(row, 'personId') === IDS.una,
        );
        const enrollmentScope =
          una && typeof una === 'object'
            ? (una as Record<string, unknown>)['scope']
            : null;
        assert.equal(JSON.stringify(enrollmentScope), '{"enrollment":true}');
        const switched = await client.POST('/api/v1/auth/context', {
          body: { grantId: IDS.delegated },
        });
        assert.equal(switched.response.status, 200);
        credentials.replace(switched.data?.credential ?? '');
        assert.equal(switched.data?.personId, IDS.ruth);
        const represented = await client.GET('/api/v1/guardian-authorities');
        assert.equal(represented.response.status, 403);
        assert.equal(
          becomunaError(represented.error)?.code,
          'context_required',
        );

        await signIn('teacher-a');
        const revoke = await client.POST(
          '/api/v1/guardian-authorities/{authorityId}/revocation',
          { params: { path: { authorityId: IDS.niaAuthority } } },
        );
        assert.equal(revoke.response.status, 200);
        assert.equal(
          psql(
            DATABASE,
            `SELECT revoked_at IS NOT NULL FROM guardian_authorities WHERE id = '${IDS.niaAuthority}'`,
          ).trim(),
          't',
        );
        const stillRuth = await signIn('guardian-a');
        assert.equal(stillRuth?.personId, IDS.ruth);
        const remaining = await client.GET('/api/v1/guardian-authorities');
        assert.deepEqual(
          (remaining.data?.items ?? []).map((row) => text(row, 'personId')),
          [IDS.ada, IDS.una],
        );
      });

      await test('WS01-05 account status and channel choice keep secrets out of the contract', async () => {
        await signIn('staff-a');
        const choice = await client.PUT('/api/v1/me/channel-choices', {
          body: {
            id: IDS.choice,
            channel: 'email',
            purpose: 'instruction',
            state: 'opted_out',
          },
          headers: { 'Idempotency-Key': IDS.choice },
        });
        assert.equal(choice.response.status, 200);
        assert.equal(text(choice.data, 'state'), 'opted_out');
        const replay = await client.PUT('/api/v1/me/channel-choices', {
          body: {
            id: IDS.choice,
            channel: 'email',
            purpose: 'instruction',
            state: 'opted_out',
          },
        });
        assert.equal(replay.response.status, 200);
        assert.equal(
          psql(
            DATABASE,
            `SELECT count(*) FROM communication_preferences WHERE person_id = '${IDS.sam}'`,
          ).trim(),
          '1',
        );
        const review = await client.GET(
          '/api/v1/organizations/{organizationId}/role-assignments',
          { params: { path: { organizationId: IDS.org } } },
        );
        assert.equal(review.response.status, 200);
        const teacherRow = (review.data?.items ?? []).find(
          (row) => text(row, 'assignmentId') === IDS.teacherAssignment,
        );
        assert.equal(text(teacherRow, 'state'), 'revoked');
        const suspended = await client.POST(
          '/api/v1/organizations/{organizationId}/accounts/{personId}/disable',
          {
            params: {
              path: { organizationId: IDS.org, personId: IDS.registrar },
            },
          },
        );
        assert.equal(suspended.response.status, 200);
        assert.equal(text(suspended.data, 'access'), 'suspended');
        assert.equal(text(suspended.data, 'accountStatus'), 'active');
        assert.equal('token' in (suspended.data ?? {}), false);
        const stillActive = await signIn('registrar-invited');
        assert.equal(stillActive?.personId, IDS.registrar);
        const hidden = await client.GET(
          '/api/v1/organizations/{organizationId}/people',
          {
            params: { path: { organizationId: IDS.org } },
            headers: { 'X-Becomuna-Organization': IDS.org },
          },
        );
        assert.equal(hidden.response.status, 404);
        await signIn('staff-a');
        const restore = await client.POST(
          '/api/v1/organizations/{organizationId}/accounts/{personId}/enable',
          {
            params: {
              path: { organizationId: IDS.org, personId: IDS.registrar },
            },
          },
        );
        assert.equal(restore.response.status, 422);
        assert.equal(
          becomunaError(restore.error)?.code,
          'invalid_precondition',
        );
        const globallyDisabled = await client.POST(
          '/api/v1/account-administration/{personId}/status',
          {
            params: { path: { personId: IDS.registrar } },
            body: { status: 'disabled' },
          },
        );
        assert.equal(globallyDisabled.response.status, 200);
        assert.equal(text(globallyDisabled.data, 'status'), 'disabled');
        const blocked = await client.POST('/api/v1/auth/sessions', {
          body: { idToken: await sign('registrar-invited') },
        });
        assert.equal(blocked.response.status, 403);
        await signIn('staff-a');
        const globallyEnabled = await client.POST(
          '/api/v1/account-administration/{personId}/status',
          {
            params: { path: { personId: IDS.registrar } },
            body: { status: 'active' },
          },
        );
        assert.equal(globallyEnabled.response.status, 200);
        assert.equal(text(globallyEnabled.data, 'status'), 'active');
        const restored = await signIn('registrar-invited');
        assert.equal(restored?.personId, IDS.registrar);
        const stored = psql(
          DATABASE,
          `SELECT status FROM accounts WHERE id = '${IDS.registrarAccount}'`,
        ).trim();
        assert.equal(stored, 'active');
      });

      await test('WS01-06 scoped authority, personas, profiles, and guardian establishment', async () => {
        await signIn('staff-a');
        const secondOperation = await client.POST(
          '/api/v1/organizations/{organizationId}/operations',
          {
            params: { path: { organizationId: IDS.org } },
            body: {
              id: IDS.operationB,
              name: 'East Learning',
              kind: 'community_learning',
            },
          },
        );
        assert.equal(secondOperation.response.status, 201);
        const secondSite = await client.POST(
          '/api/v1/organizations/{organizationId}/sites',
          {
            params: { path: { organizationId: IDS.org } },
            body: {
              id: IDS.siteB,
              operationId: IDS.operationB,
              name: 'East Room',
              kind: 'physical',
              timezone: 'America/Los_Angeles',
            },
          },
        );
        assert.equal(secondSite.response.status, 201);
        const northTeacher = 'f2000000-0000-4000-8000-000000000071';
        const northRegistrar = 'f2000000-0000-4000-8000-000000000077';
        const invite = (body: Record<string, string>) =>
          client.POST('/api/v1/organizations/{organizationId}/invitations', {
            params: { path: { organizationId: IDS.org } },
            body: body as never,
          });
        assert.equal(
          (
            await invite({
              assignmentId: 'f2000000-0000-4000-8000-000000000070',
              personId: northTeacher,
              accountId: 'f2000000-0000-4000-8000-000000000072',
              grantId: 'f2000000-0000-4000-8000-000000000073',
              contactId: 'f2000000-0000-4000-8000-000000000074',
              givenName: 'Tess',
              familyName: 'North',
              email: 'tess.north@example.test',
              roleCode: 'teacher',
              scopeKind: 'operation',
              scopeId: IDS.operation,
            })
          ).response.status,
          201,
        );
        await provisionIdentity({
          organizationId: IDS.org,
          personId: northTeacher,
          identityId: 'f2000000-0000-4000-8000-000000000075',
          subject: 'north-teacher',
        });
        await signIn('north-teacher');
        await client.POST(
          '/api/v1/role-assignments/{assignmentId}/acceptance',
          {
            params: {
              path: { assignmentId: 'f2000000-0000-4000-8000-000000000070' },
            },
          },
        );
        await signIn('staff-a');
        assert.equal(
          (
            await invite({
              assignmentId: 'f2000000-0000-4000-8000-000000000076',
              personId: northRegistrar,
              accountId: 'f2000000-0000-4000-8000-000000000078',
              grantId: 'f2000000-0000-4000-8000-000000000079',
              contactId: 'f2000000-0000-4000-8000-00000000007a',
              givenName: 'Ren',
              familyName: 'North',
              email: 'ren.north@example.test',
              roleCode: 'registrar',
              scopeKind: 'operation',
              scopeId: IDS.operation,
            })
          ).response.status,
          201,
        );
        await provisionIdentity({
          organizationId: IDS.org,
          personId: northRegistrar,
          identityId: 'f2000000-0000-4000-8000-00000000007b',
          subject: 'north-registrar',
        });
        await signIn('north-registrar');
        await client.POST(
          '/api/v1/role-assignments/{assignmentId}/acceptance',
          {
            params: {
              path: { assignmentId: 'f2000000-0000-4000-8000-000000000076' },
            },
          },
        );
        await signIn('staff-a');
        assert.equal(
          (
            await invite({
              assignmentId: IDS.eastRegistrarAssignment,
              personId: IDS.eastRegistrar,
              accountId: IDS.eastRegistrarAccount,
              grantId: IDS.eastRegistrarGrant,
              contactId: IDS.eastRegistrarContact,
              givenName: 'Eden',
              familyName: 'Registrar',
              email: 'eden.registrar@example.test',
              roleCode: 'registrar',
              scopeKind: 'operation',
              scopeId: IDS.operationB,
            })
          ).response.status,
          201,
        );
        await provisionIdentity({
          organizationId: IDS.org,
          personId: IDS.eastRegistrar,
          identityId: IDS.eastRegistrarIdentity,
          subject: 'east-registrar',
        });
        await signIn('east-registrar');
        await client.POST(
          '/api/v1/role-assignments/{assignmentId}/acceptance',
          {
            params: { path: { assignmentId: IDS.eastRegistrarAssignment } },
          },
        );
        const eastPeople = await client.GET(
          '/api/v1/organizations/{organizationId}/people',
          {
            params: { path: { organizationId: IDS.org } },
            headers: { 'X-Becomuna-Organization': IDS.org },
          },
        );
        const eastIds = (eastPeople.data?.items ?? []).map((row) =>
          text(row, 'personId'),
        );
        assert.equal(eastIds.includes(IDS.eastRegistrar), true);
        assert.equal(eastIds.includes(northTeacher), false);
        const eastOperations = await client.GET(
          '/api/v1/organizations/{organizationId}/operations',
          {
            params: { path: { organizationId: IDS.org } },
            headers: { 'X-Becomuna-Organization': IDS.org },
          },
        );
        const operationIds = (eastOperations.data?.items ?? []).map((row) =>
          text(row, 'id'),
        );
        assert.deepEqual(operationIds, [IDS.operationB]);

        await signIn('north-registrar', IDS.org);
        const westPeople = await client.GET(
          '/api/v1/organizations/{organizationId}/people',
          { params: { path: { organizationId: IDS.org } } },
        );
        const westIds = (westPeople.data?.items ?? []).map((row) =>
          text(row, 'personId'),
        );
        assert.equal(westIds.includes(northTeacher), true);
        assert.equal(westIds.includes(IDS.eastRegistrar), false);
        const named = await client.GET(
          '/api/v1/organizations/{organizationId}/people',
          {
            params: {
              path: { organizationId: IDS.org },
              query: { name: 'Tess', roleCode: 'teacher' },
            },
          },
        );
        assert.deepEqual(
          (named.data?.items ?? []).map((row) => text(row, 'personId')),
          [northTeacher],
        );
        const discovery = await discoverWorkspace(clientOptions, {
          organizationId: IDS.org,
          query: 'Tess',
          kinds: ['person'],
        });
        assert.deepEqual(
          discovery.items.map((hit) => hit.id),
          [northTeacher],
        );
        assert.deepEqual(discovery.sources, [
          { kind: 'person', state: 'complete' },
        ]);
        const foreignDiscovery = await discoverWorkspace(clientOptions, {
          organizationId: IDS.org,
          query: 'Eden',
          kinds: ['person'],
        });
        assert.deepEqual(foreignDiscovery.items, []);
        // DATA-02: deterministic filtered pages preserve registrar scope.
        const query = { roleCode: 'registrar', limit: 1 };
        const westRegistrars = await client.GET(
          '/api/v1/organizations/{organizationId}/people',
          {
            params: { path: { organizationId: IDS.org }, query },
          },
        );
        assert.equal(westRegistrars.response.status, 200);
        const expected = (westPeople.data?.items ?? [])
          .filter((row) => row.roleCode === 'registrar')
          .map((row) => row.assignmentId);
        assert.ok(expected.length > 0);
        const seen: string[] = [];
        let page = westRegistrars;
        for (let index = 0; index <= expected.length; index++) {
          assert.equal(page.response.status, 200);
          const data = page.data;
          assert.ok(data);
          assert.ok(data.items.length <= 1);
          for (const row of data.items) {
            assert.equal(row.roleCode, 'registrar');
            assert.notEqual(row.personId, IDS.eastRegistrar);
            assert.equal(seen.includes(row.assignmentId), false);
            seen.push(row.assignmentId);
          }
          if (!data.nextCursor) break;
          page = await client.GET(
            '/api/v1/organizations/{organizationId}/people',
            {
              params: {
                path: { organizationId: IDS.org },
                query: { ...query, cursor: data.nextCursor },
              },
            },
          );
        }
        assert.equal(page.data?.nextCursor, null);
        assert.deepEqual(seen, expected);
        assert.deepEqual(seen, [...seen].sort());
        const lowerCaseName = await client.GET(
          '/api/v1/organizations/{organizationId}/people',
          {
            params: {
              path: { organizationId: IDS.org },
              query: { name: 'tess', roleCode: 'teacher', limit: 1 },
            },
          },
        );
        assert.equal(lowerCaseName.response.status, 200);
        assert.deepEqual(lowerCaseName.data, named.data);
        const mismatchedRole = await client.GET(
          '/api/v1/organizations/{organizationId}/people',
          {
            params: {
              path: { organizationId: IDS.org },
              query: { name: 'Tess', roleCode: 'registrar' },
            },
          },
        );
        assert.equal(mismatchedRole.response.status, 200);
        assert.deepEqual(mismatchedRole.data, { items: [], nextCursor: null });
        const foreignName = await client.GET(
          '/api/v1/organizations/{organizationId}/people',
          {
            params: {
              path: { organizationId: IDS.org },
              query: { name: 'Eden', roleCode: 'registrar' },
            },
          },
        );
        assert.equal(foreignName.response.status, 200);
        assert.deepEqual(foreignName.data, { items: [], nextCursor: null });
        const invalidCursor = await client.GET(
          '/api/v1/organizations/{organizationId}/people',
          {
            params: {
              path: { organizationId: IDS.org },
              query: { cursor: 'invalid', roleCode: 'registrar' },
            },
          },
        );
        assert.equal(invalidCursor.response.status, 400);

        await signIn('staff-a');
        assert.equal(
          (
            await invite({
              assignmentId: IDS.siteLeaderAssignment,
              personId: IDS.siteLeader,
              accountId: IDS.siteLeaderAccount,
              grantId: IDS.siteLeaderGrant,
              contactId: IDS.siteLeaderContact,
              givenName: 'Lea',
              familyName: 'Leader',
              email: 'lea.leader@example.test',
              roleCode: 'site_leader',
              scopeKind: 'site',
              scopeId: IDS.site,
            })
          ).response.status,
          201,
        );
        await provisionIdentity({
          organizationId: IDS.org,
          personId: IDS.siteLeader,
          identityId: IDS.siteLeaderIdentity,
          subject: 'site-leader',
        });
        assert.equal(
          (
            await invite({
              assignmentId: IDS.learnerAssignment,
              personId: IDS.learner,
              accountId: IDS.learnerAccount,
              grantId: IDS.learnerGrant,
              contactId: IDS.learnerContact,
              givenName: 'Len',
              familyName: 'Learner',
              email: 'len.learner@example.test',
              roleCode: 'learner',
              scopeKind: 'site',
              scopeId: IDS.siteB,
            })
          ).response.status,
          201,
        );
        await signIn('site-leader');
        await client.POST(
          '/api/v1/role-assignments/{assignmentId}/acceptance',
          {
            params: { path: { assignmentId: IDS.siteLeaderAssignment } },
          },
        );
        const leaderPeople = await client.GET(
          '/api/v1/organizations/{organizationId}/people',
          {
            params: { path: { organizationId: IDS.org } },
            headers: { 'X-Becomuna-Organization': IDS.org },
          },
        );
        const leaderIds = (leaderPeople.data?.items ?? []).map((row) =>
          text(row, 'personId'),
        );
        assert.equal(leaderIds.includes(IDS.learner), false);
        const outsideInvite = await client.POST(
          '/api/v1/organizations/{organizationId}/invitations',
          {
            params: { path: { organizationId: IDS.org } },
            headers: { 'X-Becomuna-Organization': IDS.org },
            body: {
              assignmentId: 'f2000000-0000-4000-8000-0000000000e1',
              personId: 'f2000000-0000-4000-8000-0000000000e2',
              accountId: 'f2000000-0000-4000-8000-0000000000e3',
              grantId: 'f2000000-0000-4000-8000-0000000000e4',
              contactId: 'f2000000-0000-4000-8000-0000000000e5',
              givenName: 'Out',
              familyName: 'Side',
              email: 'out.side@example.test',
              roleCode: 'learner',
              scopeKind: 'site',
              scopeId: IDS.siteB,
            },
          },
        );
        assert.equal(outsideInvite.response.status, 404);

        await signIn('staff-a');
        assert.equal(
          (
            await invite({
              assignmentId: IDS.guardianAssignment,
              personId: IDS.guardian,
              accountId: IDS.guardianAccount,
              grantId: IDS.guardianGrant,
              contactId: IDS.guardianContact,
              givenName: 'Gia',
              familyName: 'Guardian',
              email: 'gia.guardian@example.test',
              roleCode: 'guardian',
              scopeKind: 'organization',
              scopeId: IDS.org,
            })
          ).response.status,
          201,
        );
        const invalidScopes = [
          { learning: 'true' as unknown as boolean },
          { learning: true, unknownPurpose: true },
        ];
        for (const invalidScope of invalidScopes) {
          const invalid = await client.POST(
            '/api/v1/organizations/{organizationId}/guardian-authorities',
            {
              params: { path: { organizationId: IDS.org } },
              body: {
                authorityId: IDS.guardianAuthority,
                guardianId: IDS.guardian,
                dependentId: IDS.learner,
                scope: invalidScope,
              },
              headers: { 'Idempotency-Key': IDS.guardianAuthority },
            },
          );
          assert.equal(invalid.response.status, 400);
        }
        assert.equal(
          psql(
            DATABASE,
            `SELECT count(*) FROM guardian_authorities WHERE id='${IDS.guardianAuthority}'`,
          ).trim(),
          '0',
        );
        const choices = await client.GET(
          '/api/v1/organizations/{organizationId}/guardian-choices',
          {
            params: {
              path: { organizationId: IDS.org },
              query: { limit: 99 },
            },
          },
        );
        assert.equal(choices.response.status, 200);
        assert.ok(
          choices.data?.items.some((item) => item.personId === IDS.guardian),
        );
        const authority = await client.POST(
          '/api/v1/organizations/{organizationId}/guardian-authorities',
          {
            params: { path: { organizationId: IDS.org } },
            body: {
              authorityId: IDS.guardianAuthority,
              guardianId: IDS.guardian,
              dependentId: IDS.learner,
              scope: { learning: true },
            },
            headers: { 'Idempotency-Key': IDS.guardianAuthority },
          },
        );
        assert.equal(authority.response.status, 201);
        assert.equal(text(authority.data, 'dependentId'), IDS.learner);
        assert.deepEqual(authority.data?.scope, { learning: true });
        assert.deepEqual(
          JSON.parse(
            psql(
              DATABASE,
              `SELECT scope FROM guardian_authorities WHERE id='${IDS.guardianAuthority}'`,
            ),
          ),
          { learning: true },
        );
        // One person record: roles, guardian relationships and account in one
        // permission-aware read, without duplicating the person.
        const learnerRecord = await client.GET(
          '/api/v1/organizations/{organizationId}/people/{personId}',
          {
            params: {
              path: { organizationId: IDS.org, personId: IDS.learner },
            },
          },
        );
        assert.equal(learnerRecord.response.status, 200);
        assert.equal(learnerRecord.data?.givenName, 'Len');
        assert.equal(learnerRecord.data?.canManage, true);
        assert.equal(learnerRecord.data?.email, 'len.learner@example.test');
        assert.deepEqual(
          learnerRecord.data?.roles.map((role) => [
            role.roleCode,
            role.state,
            role.scopeKind,
            role.scopeId,
          ]),
          [['learner', 'pending', 'site', IDS.siteB]],
        );
        assert.deepEqual(
          learnerRecord.data?.guardians.map((guardian) => [
            guardian.personId,
            guardian.state,
            guardian.revocable,
            guardian.scope,
          ]),
          [[IDS.guardian, 'active', true, { learning: true }]],
        );
        assert.equal(learnerRecord.data?.account?.status, 'pending');
        // A manager reads why notification email did or did not reach Len:
        // the address state and delivery facts, never content.
        const learnerEmail = await client.GET(
          '/api/v1/organizations/{organizationId}/people/{personId}/notification-deliveries',
          {
            params: {
              path: { organizationId: IDS.org, personId: IDS.learner },
            },
          },
        );
        assert.equal(learnerEmail.response.status, 200);
        assert.ok(
          ['usable', 'none', 'blocked'].includes(
            learnerEmail.data?.emailStatus ?? '',
          ),
        );
        assert.ok(Array.isArray(learnerEmail.data?.items));
        const foreignEmail = await client.GET(
          '/api/v1/organizations/{organizationId}/people/{personId}/notification-deliveries',
          {
            params: {
              path: { organizationId: IDS.org, personId: randomUUID() },
            },
          },
        );
        assert.equal(foreignEmail.response.status, 404);
        assert.ok(
          learnerRecord.data?.activity.some(
            (event) =>
              event.kind === 'guardian_established' &&
              event.recordId === IDS.guardianAuthority,
          ),
        );
        const guardianRecord = await client.GET(
          '/api/v1/organizations/{organizationId}/people/{personId}',
          {
            params: {
              path: { organizationId: IDS.org, personId: IDS.guardian },
            },
          },
        );
        assert.equal(guardianRecord.response.status, 200);
        assert.deepEqual(
          guardianRecord.data?.dependents.map((dependent) => [
            dependent.personId,
            dependent.givenName,
          ]),
          [[IDS.learner, 'Len']],
        );
        const secondRole = randomUUID();
        const assignedSecond = await client.POST(
          '/api/v1/organizations/{organizationId}/role-assignments',
          {
            params: { path: { organizationId: IDS.org } },
            body: {
              assignmentId: secondRole,
              personId: IDS.learner,
              roleCode: 'guardian',
              scopeKind: 'organization',
              scopeId: IDS.org,
            },
            headers: { 'Idempotency-Key': secondRole },
          },
        );
        assert.equal(assignedSecond.response.status, 201);
        const learnerMatches = await client.GET(
          '/api/v1/organizations/{organizationId}/person-matches',
          {
            params: {
              path: { organizationId: IDS.org },
              query: { email: ' LEN.learner@example.test ' },
            },
          },
        );
        assert.equal(learnerMatches.response.status, 200);
        assert.deepEqual(
          learnerMatches.data?.items.map((item) => [
            item.personId,
            item.established,
          ]),
          [[IDS.learner, true]],
        );
        const duplicatePerson = randomUUID();
        const duplicateAssignment = randomUUID();
        const duplicate = await client.POST(
          '/api/v1/organizations/{organizationId}/invitations',
          {
            params: { path: { organizationId: IDS.org } },
            body: {
              assignmentId: duplicateAssignment,
              personId: duplicatePerson,
              accountId: randomUUID(),
              grantId: randomUUID(),
              contactId: randomUUID(),
              givenName: 'Len',
              familyName: 'Learner',
              email: 'len.learner@example.test',
              roleCode: 'guardian',
              scopeKind: 'organization',
              scopeId: IDS.org,
            },
            headers: { 'Idempotency-Key': duplicateAssignment },
          },
        );
        assert.equal(duplicate.response.status, 409);
        assert.equal(
          psql(
            DATABASE,
            `SELECT count(*) FROM persons WHERE id='${duplicatePerson}'`,
          ).trim(),
          '0',
        );
        const multiRole = await client.GET(
          '/api/v1/organizations/{organizationId}/people/{personId}',
          {
            params: {
              path: { organizationId: IDS.org, personId: IDS.learner },
            },
          },
        );
        assert.deepEqual(
          multiRole.data?.roles.map((role) => [role.roleCode, role.state]),
          [
            ['learner', 'pending'],
            ['guardian', 'active'],
          ],
        );
        const lenDirectory = await client.GET(
          '/api/v1/organizations/{organizationId}/person-directory',
          {
            params: {
              path: { organizationId: IDS.org },
              query: { name: 'Len' },
            },
          },
        );
        assert.equal(lenDirectory.response.status, 200);
        assert.deepEqual(
          lenDirectory.data?.items.map((item) => [
            item.personId,
            item.roles.map((role) => [role.roleCode, role.state]),
          ]),
          [
            [
              IDS.learner,
              [
                ['guardian', 'active'],
                ['learner', 'pending'],
              ],
            ],
          ],
        );
        const guardianDirectory = await client.GET(
          '/api/v1/organizations/{organizationId}/person-directory',
          {
            params: {
              path: { organizationId: IDS.org },
              query: { roleCode: 'guardian', name: 'Len' },
            },
          },
        );
        assert.deepEqual(
          guardianDirectory.data?.items.map((item) => item.personId),
          [IDS.learner],
        );
        const directoryPages: {
          personId: string;
          familyName: string;
          givenName: string;
        }[] = [];
        let directoryCursor: string | undefined;
        for (let page = 0; page < 50; page += 1) {
          const result = await client.GET(
            '/api/v1/organizations/{organizationId}/person-directory',
            {
              params: {
                path: { organizationId: IDS.org },
                query: {
                  limit: 2,
                  ...(directoryCursor ? { cursor: directoryCursor } : {}),
                },
              },
            },
          );
          assert.equal(result.response.status, 200);
          directoryPages.push(...(result.data?.items ?? []));
          directoryCursor = result.data?.nextCursor ?? undefined;
          if (!directoryCursor) break;
        }
        assert.equal(directoryCursor, undefined);
        assert.equal(
          new Set(directoryPages.map((item) => item.personId)).size,
          directoryPages.length,
        );
        const directoryIds = directoryPages.map((item) => item.personId);
        assert.deepEqual(
          directoryIds,
          psql(
            DATABASE,
            `SELECT id FROM persons WHERE id IN (${directoryIds
              .map((id) => `'${id}'`)
              .join(',')}) ORDER BY lower(family_name), lower(given_name), id`,
          )
            .trim()
            .split('\n'),
        );
        assert.ok(directoryPages.some((item) => item.personId === IDS.learner));

        // People circles (0149): tags with an audience, favorites and
        // personal lists, read through the people view and its counts.
        const orgPath = { organizationId: IDS.org };
        const staffTag = randomUUID();
        const adminTag = randomUUID();
        const advisees = randomUUID();
        for (const [id, label] of [
          [staffTag, 'Mentors'],
          [adminTag, 'Under review'],
        ] as const) {
          const made = await client.POST(
            '/api/v1/organizations/{organizationId}/tags',
            { params: { path: orgPath }, body: { id, label } },
          );
          assert.equal(made.response.status, 201);
        }
        const restricted = await client.PUT(
          '/api/v1/organizations/{organizationId}/tags/{tagId}',
          {
            params: { path: { ...orgPath, tagId: adminTag } },
            body: { label: 'Under review', audience: 'admin', archived: false },
          },
        );
        assert.equal(restricted.response.status, 200);
        assert.deepEqual(restricted.data, {
          id: adminTag,
          label: 'Under review',
          audience: 'admin',
          archivedAt: null,
        });
        const tagLearner = (tagId: string) =>
          client.PUT(
            '/api/v1/organizations/{organizationId}/people/{personId}/tags/{tagId}',
            { params: { path: { ...orgPath, personId: IDS.learner, tagId } } },
          );
        const untagLearner = (tagId: string) =>
          client.DELETE(
            '/api/v1/organizations/{organizationId}/people/{personId}/tags/{tagId}',
            { params: { path: { ...orgPath, personId: IDS.learner, tagId } } },
          );
        assert.deepEqual((await tagLearner(staffTag)).data, {
          personId: IDS.learner,
          tagId: staffTag,
          tagged: true,
        });
        assert.equal((await tagLearner(staffTag)).response.status, 200);
        assert.equal((await tagLearner(adminTag)).response.status, 200);
        assert.equal(
          psql(
            DATABASE,
            `SELECT count(*) FROM audit_events WHERE object_id='${IDS.learner}' AND action='person.tag.added'`,
          ).trim(),
          '2',
        );
        const catalog = async (includeArchived?: boolean) => {
          const read = await client.GET(
            '/api/v1/organizations/{organizationId}/tag-catalog',
            {
              params: {
                path: orgPath,
                query: includeArchived === undefined ? {} : { includeArchived },
              },
            },
          );
          assert.equal(read.response.status, 200);
          return (read.data?.items ?? []).filter((tag) =>
            [staffTag, adminTag].some((id) => id === tag.id),
          );
        };
        assert.deepEqual(
          (await catalog()).map((tag) => [
            tag.label,
            tag.audience,
            tag.personCount,
          ]),
          [
            ['Mentors', 'staff', 1],
            ['Under review', 'admin', 1],
          ],
        );
        const favorite = await client.PUT(
          '/api/v1/organizations/{organizationId}/people/{personId}/favorite',
          { params: { path: { ...orgPath, personId: IDS.learner } } },
        );
        assert.deepEqual(favorite.data, {
          personId: IDS.learner,
          favorite: true,
        });
        const ownFavorite = await client.PUT(
          '/api/v1/organizations/{organizationId}/people/{personId}/favorite',
          {
            params: {
              path: {
                ...orgPath,
                personId: psql(
                  DATABASE,
                  `SELECT g.person_id FROM auth_identities i JOIN account_person_grants g ON g.account_id = i.account_id AND g.grant_kind = 'self' WHERE i.subject = 'staff-a' LIMIT 1`,
                ).trim(),
              },
            },
          },
        );
        assert.equal(ownFavorite.response.status, 422);
        const savedList = await client.PUT(
          '/api/v1/organizations/{organizationId}/person-lists/{listId}',
          {
            params: { path: { ...orgPath, listId: advisees } },
            body: { name: ' Advisees ' },
          },
        );
        assert.deepEqual(savedList.data, { id: advisees, name: 'Advisees' });
        const added = await client.PUT(
          '/api/v1/organizations/{organizationId}/person-lists/{listId}/members/{personId}',
          {
            params: {
              path: { ...orgPath, listId: advisees, personId: IDS.learner },
            },
          },
        );
        assert.deepEqual(added.data, {
          listId: advisees,
          personId: IDS.learner,
          member: true,
        });
        const lists = await client.GET(
          '/api/v1/organizations/{organizationId}/person-lists',
          { params: { path: orgPath } },
        );
        assert.deepEqual(
          lists.data?.items.map((list) => [
            list.id,
            list.name,
            list.memberCount,
          ]),
          [[advisees, 'Advisees', 1]],
        );
        const peopleView = async (
          query: {
            tagId?: string;
            listId?: string;
            favorites?: boolean;
            limit?: number;
          } = {},
        ) => {
          const read = await client.GET(
            '/api/v1/organizations/{organizationId}/people-view',
            { params: { path: orgPath, query } },
          );
          return read;
        };
        // Without circles the view lists the same people as the directory.
        const everyone = await peopleView({ limit: 99 });
        assert.equal(everyone.response.status, 200);
        assert.deepEqual(
          everyone.data?.items.map((item) => item.personId),
          directoryIds,
        );
        for (const query of [
          { tagId: adminTag },
          { favorites: true },
          { listId: advisees },
        ]) {
          const circle = await peopleView(query);
          assert.equal(circle.response.status, 200, JSON.stringify(query));
          assert.deepEqual(
            circle.data?.items.map((item) => [
              item.personId,
              item.tags.map((tag) => tag.label),
              item.favorite,
            ]),
            [[IDS.learner, ['Mentors', 'Under review'], true]],
          );
        }
        const facets = await client.GET(
          '/api/v1/organizations/{organizationId}/people-facets',
          { params: { path: orgPath } },
        );
        assert.equal(facets.response.status, 200);
        const facetCount = (facet: string, key: string) =>
          facets.data?.items.find(
            (item) => item.facet === facet && item.key === key,
          )?.count;
        assert.equal(facetCount('all', 'all'), directoryIds.length);
        assert.equal(facetCount('favorites', 'favorites'), 1);
        assert.ok((facetCount('role', 'guardian') ?? 0) >= 1);

        // A registrar reads the directory but does not manage it: admin
        // tags, other people's favorites and lists stay hidden.
        const reader = {
          assignmentId: randomUUID(),
          personId: randomUUID(),
          accountId: randomUUID(),
          grantId: randomUUID(),
          contactId: randomUUID(),
        };
        const readerInvite = await client.POST(
          '/api/v1/organizations/{organizationId}/invitations',
          {
            params: { path: orgPath },
            body: {
              ...reader,
              givenName: 'Rory',
              familyName: 'Reader',
              email: 'rory.reader@example.test',
              roleCode: 'registrar',
              scopeKind: 'organization',
              scopeId: IDS.org,
            },
          },
        );
        assert.equal(readerInvite.response.status, 201);
        const readerBinding = await provisionIdentity({
          organizationId: IDS.org,
          personId: reader.personId,
          identityId: randomUUID(),
          subject: 'circles-registrar',
        });
        assert.equal(readerBinding.response.status, 201);
        await signIn('circles-registrar');
        const readerAccepted = await client.POST(
          '/api/v1/role-assignments/{assignmentId}/acceptance',
          { params: { path: { assignmentId: reader.assignmentId } } },
        );
        assert.equal(readerAccepted.response.status, 200);
        assert.deepEqual(
          (await catalog()).map((tag) => tag.label),
          ['Mentors'],
        );
        assert.equal(
          (await peopleView({ tagId: adminTag })).response.status,
          404,
        );
        assert.equal(
          (await peopleView({ listId: advisees })).response.status,
          404,
        );
        const registrarTagged = await peopleView({ tagId: staffTag });
        assert.deepEqual(
          registrarTagged.data?.items.map((item) => [
            item.personId,
            item.tags.map((tag) => tag.label),
            item.favorite,
          ]),
          [[IDS.learner, ['Mentors'], false]],
        );
        assert.equal((await tagLearner(staffTag)).response.status, 404);
        const registrarLists = await client.GET(
          '/api/v1/organizations/{organizationId}/person-lists',
          { params: { path: orgPath } },
        );
        assert.deepEqual(registrarLists.data?.items, []);
        const foreignMember = await client.PUT(
          '/api/v1/organizations/{organizationId}/person-lists/{listId}/members/{personId}',
          {
            params: {
              path: { ...orgPath, listId: advisees, personId: IDS.learner },
            },
          },
        );
        assert.equal(foreignMember.response.status, 404);

        // Archived tags are kept but neither offered nor applied; then the
        // learner's circles are cleared again.
        await signIn('staff-a');
        const archived = await client.PUT(
          '/api/v1/organizations/{organizationId}/tags/{tagId}',
          {
            params: { path: { ...orgPath, tagId: staffTag } },
            body: { label: 'Mentors', audience: 'staff', archived: true },
          },
        );
        assert.equal(archived.response.status, 200);
        assert.ok(archived.data?.archivedAt);
        assert.equal((await untagLearner(staffTag)).response.status, 200);
        assert.equal((await tagLearner(staffTag)).response.status, 422);
        assert.deepEqual(
          (await catalog()).map((tag) => tag.label),
          ['Under review'],
        );
        assert.deepEqual(
          (await catalog(true)).map((tag) => tag.label),
          ['Mentors', 'Under review'],
        );
        assert.deepEqual((await untagLearner(adminTag)).data, {
          personId: IDS.learner,
          tagId: adminTag,
          tagged: false,
        });
        assert.equal((await untagLearner(adminTag)).response.status, 200);
        const unfavorite = await client.DELETE(
          '/api/v1/organizations/{organizationId}/people/{personId}/favorite',
          { params: { path: { ...orgPath, personId: IDS.learner } } },
        );
        assert.deepEqual(unfavorite.data, {
          personId: IDS.learner,
          favorite: false,
        });
        for (let attempt = 0; attempt < 2; attempt += 1) {
          const archivedList = await client.DELETE(
            '/api/v1/organizations/{organizationId}/person-lists/{listId}',
            { params: { path: { ...orgPath, listId: advisees } } },
          );
          assert.deepEqual(archivedList.data, { id: advisees });
        }
        assert.deepEqual(
          (
            await client.GET(
              '/api/v1/organizations/{organizationId}/person-lists',
              { params: { path: orgPath } },
            )
          ).data?.items,
          [],
        );
        assert.equal(
          (await peopleView({ listId: advisees })).response.status,
          404,
        );
        assert.deepEqual(
          (await peopleView({ favorites: true })).data?.items,
          [],
        );
        const readerRevoked = await client.POST(
          '/api/v1/role-assignments/{assignmentId}/revocation',
          { params: { path: { assignmentId: reader.assignmentId } } },
        );
        assert.equal(readerRevoked.response.status, 200);
        assert.equal(
          psql(
            DATABASE,
            `SELECT count(*) FROM person_contacts WHERE lower(value)='len.learner@example.test'`,
          ).trim(),
          '1',
        );
        const revokedSecond = await client.POST(
          '/api/v1/role-assignments/{assignmentId}/revocation',
          { params: { path: { assignmentId: secondRole } } },
        );
        assert.equal(revokedSecond.response.status, 200);
        const unknownPerson = await client.GET(
          '/api/v1/organizations/{organizationId}/people/{personId}',
          {
            params: {
              path: { organizationId: IDS.org, personId: IDS.ada },
            },
          },
        );
        assert.equal(unknownPerson.response.status, 404);
        await signIn('outsider');
        const crossTenant = await client.GET(
          '/api/v1/organizations/{organizationId}/people/{personId}',
          {
            params: {
              path: { organizationId: IDS.org, personId: IDS.learner },
            },
          },
        );
        assert.equal(crossTenant.response.status, 404);
        const crossTenantMatches = await client.GET(
          '/api/v1/organizations/{organizationId}/person-matches',
          {
            params: {
              path: { organizationId: IDS.org },
              query: { email: 'len.learner@example.test' },
            },
          },
        );
        assert.equal(crossTenantMatches.response.status, 404);
        const crossTenantDirectory = await client.GET(
          '/api/v1/organizations/{organizationId}/person-directory',
          { params: { path: { organizationId: IDS.org } } },
        );
        assert.equal(crossTenantDirectory.response.status, 404);
        const crossTenantDetails = await client.GET(
          '/api/v1/organizations/{organizationId}/people/{personId}/details',
          {
            params: {
              path: { organizationId: IDS.org, personId: IDS.learner },
            },
          },
        );
        assert.equal(crossTenantDetails.response.status, 404);
        const crossTenantExpiring = await client.GET(
          '/api/v1/organizations/{organizationId}/expiring-qualifications',
          { params: { path: { organizationId: IDS.org } } },
        );
        assert.equal(crossTenantExpiring.response.status, 404);
        await signIn('staff-a');
        const profile = await client.PUT(
          '/api/v1/organizations/{organizationId}/operations/{operationId}/profiles/{profileId}',
          {
            params: {
              path: {
                organizationId: IDS.org,
                operationId: IDS.operation,
                profileId: IDS.profile,
              },
            },
            body: {
              personId: northTeacher,
              displayName: 'Tess Teacher',
              birthDate: '2014-04-02',
              localIdentifier: 'NORTH-014',
            },
            headers: { 'Idempotency-Key': IDS.profile },
          },
        );
        assert.equal(profile.response.status, 200);
        assert.equal(text(profile.data, 'localIdentifier'), 'NORTH-014');
        const managerProfiles = await client.GET(
          '/api/v1/organizations/{organizationId}/operations/{operationId}/profiles',
          {
            params: {
              path: { organizationId: IDS.org, operationId: IDS.operation },
            },
          },
        );
        assert.equal(
          text(managerProfiles.data?.items?.[0], 'birthDate'),
          '2014-04-02',
        );
        // An existing profile can be corrected for the same person and operation.
        const putProfile = (body: {
          personId: string;
          displayName: string;
          birthDate: string;
          localIdentifier: string;
        }) =>
          client.PUT(
            '/api/v1/organizations/{organizationId}/operations/{operationId}/profiles/{profileId}',
            {
              params: {
                path: {
                  organizationId: IDS.org,
                  operationId: IDS.operation,
                  profileId: IDS.profile,
                },
              },
              body,
            },
          );
        const corrected = await putProfile({
          personId: northTeacher,
          displayName: 'Tess T. Teacher',
          birthDate: '2014-04-02',
          localIdentifier: 'NORTH-015',
        });
        assert.equal(corrected.response.status, 200);
        assert.equal(
          psql(
            DATABASE,
            `SELECT display_name || '|' || local_identifier FROM person_operation_profiles WHERE id='${IDS.profile}'`,
          ).trim(),
          'Tess T. Teacher|NORTH-015',
        );
        assert.equal(
          psql(
            DATABASE,
            `SELECT count(*) FROM audit_events WHERE object_id='${IDS.profile}' AND action='person_operation_profile_updated'`,
          ).trim(),
          '1',
        );
        const otherPerson = await putProfile({
          personId: IDS.learner,
          displayName: 'Tess Teacher',
          birthDate: '2014-04-02',
          localIdentifier: 'NORTH-014',
        });
        assert.equal(otherPerson.response.status, 409);
        const restored = await putProfile({
          personId: northTeacher,
          displayName: 'Tess Teacher',
          birthDate: '2014-04-02',
          localIdentifier: 'NORTH-014',
        });
        assert.equal(restored.response.status, 200);
        await signIn('north-registrar', IDS.org);
        const registrarProfiles = await client.GET(
          '/api/v1/organizations/{organizationId}/operations/{operationId}/profiles',
          {
            params: {
              path: { organizationId: IDS.org, operationId: IDS.operation },
            },
          },
        );
        assert.equal(registrarProfiles.response.status, 200);
        assert.equal(
          text(registrarProfiles.data?.items?.[0], 'localIdentifier'),
          'NORTH-014',
        );
        assert.equal(registrarProfiles.data?.items?.[0]?.['birthDate'], null);

        // The deeper record: registrars see workload and safety sections, never
        // the audit trail, finance or professional records.
        const registrarDetails = await client.GET(
          '/api/v1/organizations/{organizationId}/people/{personId}/details',
          {
            params: {
              path: { organizationId: IDS.org, personId: northTeacher },
            },
          },
        );
        assert.equal(registrarDetails.response.status, 200);
        assert.equal(registrarDetails.data?.adult, false);
        assert.deepEqual(registrarDetails.data?.teachingLoad, []);
        assert.equal(registrarDetails.data?.audit, null);
        assert.equal(registrarDetails.data?.purchases, null);
        assert.equal(registrarDetails.data?.qualifications, null);
        assert.equal(registrarDetails.data?.communication, null);
        assert.equal(registrarDetails.data?.canOffboard, false);
        const registrarOffboard = await client.POST(
          '/api/v1/organizations/{organizationId}/people/{personId}/offboarding',
          {
            params: {
              path: { organizationId: IDS.org, personId: northTeacher },
            },
            body: { reason: 'Not permitted' },
          },
        );
        assert.equal(registrarOffboard.response.status, 404);

        await signIn('staff-a', IDS.org);
        const scheduleStart = new Date();
        const schedule = await client.GET(
          '/api/v1/organizations/{organizationId}/people/{personId}/schedule',
          {
            params: {
              path: { organizationId: IDS.org, personId: northTeacher },
              query: {
                start: scheduleStart.toISOString(),
                end: new Date(
                  scheduleStart.getTime() + 7 * 86_400_000,
                ).toISOString(),
              },
            },
          },
        );
        assert.equal(schedule.response.status, 200);
        assert.ok(Array.isArray(schedule.data?.items));
        const longSchedule = await client.GET(
          '/api/v1/organizations/{organizationId}/people/{personId}/schedule',
          {
            params: {
              path: { organizationId: IDS.org, personId: northTeacher },
              query: {
                start: scheduleStart.toISOString(),
                end: new Date(
                  scheduleStart.getTime() + 120 * 86_400_000,
                ).toISOString(),
              },
            },
          },
        );
        assert.equal(longSchedule.response.status, 422);

        const qualificationId = randomUUID();
        const inTenDays = new Date(Date.now() + 10 * 86_400_000).toISOString();
        const qualificationBody = {
          kind: 'clearance' as const,
          title: 'Background check',
          issuer: 'State registry',
          identifier: 'BC-1001',
          validFrom: new Date(Date.now() - 86_400_000).toISOString(),
          validTo: inTenDays,
          verified: true,
        };
        const recordQualification = (body: typeof qualificationBody) =>
          client.PUT(
            '/api/v1/organizations/{organizationId}/people/{personId}/qualifications/{qualificationId}',
            {
              params: {
                path: {
                  organizationId: IDS.org,
                  personId: northTeacher,
                  qualificationId,
                },
              },
              body,
              headers: { 'Idempotency-Key': qualificationId },
            },
          );
        const recorded = await recordQualification(qualificationBody);
        assert.equal(recorded.response.status, 200);
        assert.equal(recorded.data?.state, 'verified');
        assert.equal(
          (await recordQualification(qualificationBody)).response.status,
          200,
        );
        assert.equal(
          (
            await recordQualification({
              ...qualificationBody,
              issuer: 'Other registry',
            })
          ).response.status,
          409,
        );
        const expiring = await client.GET(
          '/api/v1/organizations/{organizationId}/expiring-qualifications',
          {
            params: {
              path: { organizationId: IDS.org },
              query: { withinDays: 30 },
            },
          },
        );
        assert.deepEqual(
          expiring.data?.items.map((item) => [
            item.qualificationId,
            item.personId,
            item.expired,
          ]),
          [[qualificationId, northTeacher, false]],
        );

        const teacherAssignment = 'f2000000-0000-4000-8000-000000000070';
        const setEnd = (validTo: string | null) =>
          client.PUT(
            '/api/v1/organizations/{organizationId}/role-assignments/{assignmentId}/end',
            {
              params: {
                path: {
                  organizationId: IDS.org,
                  assignmentId: teacherAssignment,
                },
              },
              body: { validTo },
            },
          );
        const roleEndsAt = new Date(Date.now() + 30 * 86_400_000).toISOString();
        const ended = await setEnd(roleEndsAt);
        assert.equal(ended.response.status, 200);
        assert.equal(
          new Date(ended.data?.validTo ?? '').toISOString(),
          roleEndsAt,
        );
        assert.equal(
          (await setEnd(new Date(Date.now() - 86_400_000).toISOString()))
            .response.status,
          422,
        );
        const wrongOrganizationEnd = await client.PUT(
          '/api/v1/organizations/{organizationId}/role-assignments/{assignmentId}/end',
          {
            params: {
              path: {
                organizationId: IDS.harbor,
                assignmentId: teacherAssignment,
              },
            },
            headers: { 'X-Becomuna-Organization': IDS.harbor },
            body: { validTo: null },
          },
        );
        assert.equal(wrongOrganizationEnd.response.status, 404);
        assert.equal((await setEnd(null)).response.status, 200);
        assert.equal(
          psql(
            DATABASE,
            `SELECT count(*) || '|' || bool_and(ra.valid_to IS NULL) FROM audit_events ae JOIN role_assignments ra ON ra.id = ae.object_id WHERE ae.object_id='${teacherAssignment}' AND ae.action='role_assignment_end_set'`,
          ).trim(),
          '2|true',
        );

        const managerDetails = await client.GET(
          '/api/v1/organizations/{organizationId}/people/{personId}/details',
          {
            params: {
              path: { organizationId: IDS.org, personId: northTeacher },
            },
          },
        );
        assert.equal(managerDetails.response.status, 200);
        assert.equal(managerDetails.data?.canOffboard, true);
        assert.equal(managerDetails.data?.canRecordQualifications, true);
        assert.equal(managerDetails.data?.canAddGuardian, true);
        assert.deepEqual(managerDetails.data?.purchases, []);
        assert.ok(managerDetails.data?.communication);
        assert.deepEqual(
          managerDetails.data?.qualifications?.map((item) => [
            item.qualificationId,
            item.state,
            item.expiringSoon,
            item.identifier,
          ]),
          [[qualificationId, 'verified', true, 'BC-1001']],
        );
        const auditActions = new Set(
          managerDetails.data?.audit?.map((event) => event.action),
        );
        for (const action of [
          'person_operation_profile_updated',
          'professional_qualification_recorded',
          'role_assignment_end_set',
        ]) {
          assert.ok(auditActions.has(action), action);
        }
        assert.ok(
          managerDetails.data?.audit?.every(
            (event) => event.actorName !== null,
          ),
        );

        const decide = (body: {
          decision: 'verify' | 'revoke';
          reason?: string;
        }) =>
          client.POST(
            '/api/v1/organizations/{organizationId}/qualifications/{qualificationId}/decision',
            {
              params: {
                path: { organizationId: IDS.org, qualificationId },
              },
              body,
            },
          );
        assert.equal(
          (await decide({ decision: 'revoke' })).response.status,
          422,
        );
        const revokedQualification = await decide({
          decision: 'revoke',
          reason: 'Superseded by renewal',
        });
        assert.equal(revokedQualification.data?.state, 'revoked');
        assert.equal(
          psql(
            DATABASE,
            `SELECT state || '|' || revocation_reason FROM professional_qualifications WHERE id='${qualificationId}'`,
          ).trim(),
          'revoked|Superseded by renewal',
        );

        const byLocalIdentifier = await client.GET(
          '/api/v1/organizations/{organizationId}/person-directory',
          {
            params: {
              path: { organizationId: IDS.org },
              query: { name: 'north-014' },
            },
          },
        );
        assert.deepEqual(
          byLocalIdentifier.data?.items.map((item) => item.personId),
          [northTeacher],
        );
        const byEmail = await client.GET(
          '/api/v1/organizations/{organizationId}/person-directory',
          {
            params: {
              path: { organizationId: IDS.org },
              query: { name: 'Tess.North@example.test' },
            },
          },
        );
        assert.deepEqual(
          byEmail.data?.items.map((item) => item.personId),
          [northTeacher],
        );
        const pendingDirectory = await client.GET(
          '/api/v1/organizations/{organizationId}/person-directory',
          {
            params: {
              path: { organizationId: IDS.org },
              query: { state: 'pending', limit: 99 },
            },
          },
        );
        assert.equal(pendingDirectory.response.status, 200);
        assert.ok(
          pendingDirectory.data?.items.every((item) =>
            item.roles.some((role) => role.state === 'pending'),
          ),
        );
        assert.equal(
          pendingDirectory.data?.items.some(
            (item) => item.personId === northTeacher,
          ),
          false,
        );
        const unknownSite = await client.GET(
          '/api/v1/organizations/{organizationId}/person-directory',
          {
            params: {
              path: { organizationId: IDS.org },
              query: { siteId: randomUUID() },
            },
          },
        );
        assert.deepEqual(unknownSite.data?.items, []);

        // Offboarding ends roles with a recorded reason, never for oneself.
        const leaver = randomUUID();
        const leaverAssignment = randomUUID();
        assert.equal(
          (
            await invite({
              assignmentId: leaverAssignment,
              personId: leaver,
              accountId: randomUUID(),
              grantId: randomUUID(),
              contactId: randomUUID(),
              givenName: 'Lee',
              familyName: 'Leaver',
              email: 'lee.leaver@example.test',
              roleCode: 'teacher',
              scopeKind: 'operation',
              scopeId: IDS.operation,
            })
          ).response.status,
          201,
        );
        const offboard = (personId: string, reason: string) =>
          client.POST(
            '/api/v1/organizations/{organizationId}/people/{personId}/offboarding',
            {
              params: { path: { organizationId: IDS.org, personId } },
              body: { reason },
            },
          );
        const staffPerson = psql(
          DATABASE,
          `SELECT g.person_id FROM auth_identities i JOIN account_person_grants g ON g.account_id = i.account_id AND g.grant_kind = 'self' WHERE i.subject = 'staff-a' LIMIT 1`,
        ).trim();
        assert.equal(
          (await offboard(staffPerson, 'Leaving')).response.status,
          422,
        );
        const offboarded = await offboard(leaver, 'Contract ended');
        assert.equal(offboarded.response.status, 200);
        assert.equal(offboarded.data?.revokedRoles, 1);
        assert.equal(
          psql(
            DATABASE,
            `SELECT (revoked_at IS NOT NULL)::text FROM role_assignments WHERE id='${leaverAssignment}'`,
          ).trim(),
          'true',
        );
        assert.equal(
          psql(
            DATABASE,
            `SELECT details->>'reason' FROM audit_events WHERE object_id='${leaver}' AND action='person_offboarded'`,
          ).trim(),
          'Contract ended',
        );

        await signIn('staff-a');
        assert.equal(
          (
            await invite({
              assignmentId: IDS.facilitatorAssignment,
              personId: IDS.facilitator,
              accountId: IDS.facilitatorAccount,
              grantId: IDS.facilitatorGrant,
              contactId: IDS.facilitatorContact,
              givenName: 'Faye',
              familyName: 'Facilitator',
              email: 'faye.facilitator@example.test',
              roleCode: 'room_facilitator',
              scopeKind: 'site',
              scopeId: IDS.site,
            })
          ).response.status,
          201,
        );
        assert.equal(
          (
            await invite({
              assignmentId: IDS.partnerAssignment,
              personId: IDS.partner,
              accountId: IDS.partnerAccount,
              grantId: IDS.partnerGrant,
              contactId: IDS.partnerContact,
              givenName: 'Pat',
              familyName: 'Partner',
              email: 'pat.partner@example.test',
              roleCode: 'partner_administrator',
              scopeKind: 'organization',
              scopeId: IDS.org,
            })
          ).response.status,
          201,
        );
        const classTeacher = await client.POST(
          '/api/v1/organizations/{organizationId}/invitations',
          {
            params: { path: { organizationId: IDS.harbor } },
            headers: { 'X-Becomuna-Organization': IDS.harbor },
            body: {
              assignmentId: IDS.classTeacherAssignment,
              personId: IDS.classTeacher,
              accountId: IDS.classTeacherAccount,
              grantId: IDS.classTeacherGrant,
              contactId: IDS.classTeacherContact,
              givenName: 'Cora',
              familyName: 'Class',
              email: 'cora.class@example.test',
              roleCode: 'teacher',
              scopeKind: 'class',
              scopeId: IDS.harborClass,
            },
          },
        );
        assert.equal(classTeacher.response.status, 201);
        await provisionIdentity({
          organizationId: IDS.harbor,
          personId: IDS.classTeacher,
          identityId: 'f2000000-0000-4000-8000-000000000067',
          subject: 'class-teacher',
        });
        await signIn('class-teacher');
        await client.POST(
          '/api/v1/role-assignments/{assignmentId}/acceptance',
          {
            params: { path: { assignmentId: IDS.classTeacherAssignment } },
          },
        );
        const classDirectory = await client.GET(
          '/api/v1/organizations/{organizationId}/people',
          {
            params: { path: { organizationId: IDS.harbor } },
            headers: { 'X-Becomuna-Organization': IDS.harbor },
          },
        );
        assert.equal(classDirectory.response.status, 404);
        await signIn('staff-a', IDS.harbor);
        const harborPeople = await client.GET(
          '/api/v1/organizations/{organizationId}/people',
          {
            params: {
              path: { organizationId: IDS.harbor },
              query: { roleCode: 'teacher' },
            },
            headers: { 'X-Becomuna-Organization': IDS.harbor },
          },
        );
        assert.equal(
          (harborPeople.data?.items ?? []).some(
            (row) => text(row, 'personId') === IDS.classTeacher,
          ),
          true,
        );

        const revokedBind = await provisionIdentity({
          organizationId: IDS.org,
          personId: IDS.teacher,
          identityId: 'f2000000-0000-4000-8000-0000000000e6',
          subject: 'teacher-revoked-again',
        });
        assert.equal(revokedBind.response.status, 404);

        await signIn('outsider', IDS.fields);
        const foreignSuspend = await client.POST(
          '/api/v1/organizations/{organizationId}/accounts/{personId}/disable',
          {
            params: {
              path: { organizationId: IDS.org, personId: IDS.eastRegistrar },
            },
            headers: { 'X-Becomuna-Organization': IDS.org },
          },
        );
        assert.equal(foreignSuspend.response.status, 404);
        const foreignDisable = await client.POST(
          '/api/v1/account-administration/{personId}/status',
          {
            params: { path: { personId: IDS.eastRegistrar } },
            body: { status: 'disabled' },
            headers: { 'X-Becomuna-Organization': IDS.fields },
          },
        );
        assert.equal(foreignDisable.response.status, 404);
        assert.equal(
          psql(
            DATABASE,
            `SELECT status FROM accounts WHERE id = '${IDS.eastRegistrarAccount}'`,
          ).trim(),
          'active',
        );
      });

      await test('WS01-08 generalized site readback and lifecycle remain scoped and replay-safe', async () => {
        await signIn('staff-a');
        const organization = await client.POST('/api/v1/organizations', {
          body: {
            id: IDS.lifecycleOrganization,
            name: 'Independent Learning Cooperative',
            legalName: 'Independent Learning Cooperative',
          },
          headers: { 'Idempotency-Key': IDS.lifecycleOrganization },
        });
        assert.equal(organization.response.status, 201);
        const operation = await client.POST(
          '/api/v1/organizations/{organizationId}/operations',
          {
            params: { path: { organizationId: IDS.lifecycleOrganization } },
            body: {
              id: IDS.lifecycleOperation,
              name: 'Neighborhood Learning',
              kind: 'community_learning',
            },
          },
        );
        assert.equal(operation.response.status, 201);
        for (const [id, name] of [
          [IDS.lifecycleSite, 'West Neighborhood Studio'],
          [IDS.independentSite, 'East Neighborhood Studio'],
        ] as const) {
          const site = await client.POST(
            '/api/v1/organizations/{organizationId}/sites',
            {
              params: { path: { organizationId: IDS.lifecycleOrganization } },
              body: {
                id,
                operationId: IDS.lifecycleOperation,
                name,
                kind: 'physical',
                timezone: 'America/Denver',
              },
            },
          );
          assert.equal(site.response.status, 201, JSON.stringify(site.error));
        }

        await signIn('staff-a', IDS.lifecycleOrganization);
        const transition = (
          siteId: string,
          id: string,
          expectedRevision: number,
          action: 'close' | 'reopen',
          organizationId: string = IDS.lifecycleOrganization,
        ) =>
          client.POST(
            '/api/v1/organizations/{organizationId}/sites/{siteId}/transitions',
            {
              params: { path: { organizationId, siteId } },
              headers: {
                'Idempotency-Key': id,
                'X-Becomuna-Organization': organizationId,
              },
              body: { id, expectedRevision, action },
            },
          );
        const readSite = (siteId: string) =>
          client.GET('/api/v1/organizations/{organizationId}/sites/{siteId}', {
            params: {
              path: { organizationId: IDS.lifecycleOrganization, siteId },
            },
            headers: {
              'X-Becomuna-Organization': IDS.lifecycleOrganization,
            },
          });

        const west = await readSite(IDS.lifecycleSite);
        const east = await readSite(IDS.independentSite);
        assert.equal(west.response.status, 200, JSON.stringify(west.error));
        assert.equal(east.response.status, 200, JSON.stringify(east.error));
        assert.equal(text(west.data, 'name'), 'West Neighborhood Studio');
        assert.equal(text(east.data, 'name'), 'East Neighborhood Studio');
        assert.equal(text(west.data, 'operationId'), IDS.lifecycleOperation);
        assert.equal(text(west.data, 'revision'), '1');
        assert.equal(text(east.data, 'revision'), '1');

        const foreignSite = await client.GET(
          '/api/v1/organizations/{organizationId}/sites/{siteId}',
          {
            params: {
              path: {
                organizationId: IDS.lifecycleOrganization,
                siteId: IDS.site,
              },
            },
            headers: {
              'X-Becomuna-Organization': IDS.lifecycleOrganization,
            },
          },
        );
        assert.equal(foreignSite.response.status, 404);

        const scopedInvitation = await client.POST(
          '/api/v1/organizations/{organizationId}/invitations',
          {
            params: { path: { organizationId: IDS.lifecycleOrganization } },
            body: {
              assignmentId: IDS.scopedReaderAssignment,
              personId: IDS.scopedReader,
              accountId: IDS.scopedReaderAccount,
              grantId: IDS.scopedReaderGrant,
              contactId: IDS.scopedReaderContact,
              givenName: 'Riley',
              familyName: 'Reader',
              email: 'riley.reader@example.test',
              roleCode: 'site_leader',
              scopeKind: 'site',
              scopeId: IDS.independentSite,
            },
          },
        );
        assert.equal(
          scopedInvitation.response.status,
          201,
          JSON.stringify(scopedInvitation.error),
        );
        const scopedIdentity = await provisionIdentity({
          organizationId: IDS.lifecycleOrganization,
          personId: IDS.scopedReader,
          identityId: IDS.scopedReaderIdentity,
          subject: 'scoped-reader',
        });
        assert.equal(scopedIdentity.response.status, 201);
        await signIn('scoped-reader', IDS.lifecycleOrganization);
        const scopedAcceptance = await client.POST(
          '/api/v1/role-assignments/{assignmentId}/acceptance',
          {
            params: { path: { assignmentId: IDS.scopedReaderAssignment } },
          },
        );
        assert.equal(scopedAcceptance.response.status, 200);
        const assignedSite = await readSite(IDS.independentSite);
        assert.equal(assignedSite.response.status, 200);
        const wrongScope = await readSite(IDS.lifecycleSite);
        assert.equal(wrongScope.response.status, 404);
        const wrongScopeTransition = await transition(
          IDS.lifecycleSite,
          IDS.scopedDeniedCloseEvent,
          1,
          'close',
        );
        assert.equal(wrongScopeTransition.response.status, 404);

        await signIn('site-leader', IDS.org);
        const hidden = await readSite(IDS.lifecycleSite);
        assert.equal(hidden.response.status, 404);
        const denied = await transition(
          IDS.lifecycleSite,
          IDS.deniedCloseEvent,
          1,
          'close',
        );
        assert.equal(denied.response.status, 404);
        assert.equal(
          psql(
            DATABASE,
            `SELECT status FROM sites WHERE id = '${IDS.lifecycleSite}'`,
          ).trim(),
          'active',
        );

        await signIn('staff-a', IDS.lifecycleOrganization);
        const closeInput = [IDS.closeEvent, 1, 'close'] as const;
        const closed = await transition(IDS.lifecycleSite, ...closeInput);
        assert.equal(closed.response.status, 200, JSON.stringify(closed.error));
        assert.equal(text(closed.data, 'status'), 'closed');
        assert.equal(text(closed.data, 'revision'), '2');
        const closeReplay = await transition(IDS.lifecycleSite, ...closeInput);
        assert.equal(closeReplay.response.status, 200);
        assert.deepEqual(closeReplay.data, closed.data);
        const replayConflict = await transition(
          IDS.lifecycleSite,
          IDS.closeEvent,
          2,
          'reopen',
        );
        assert.equal(replayConflict.response.status, 409);
        assert.equal(
          psql(
            DATABASE,
            `SELECT status FROM sites WHERE id = '${IDS.lifecycleSite}'`,
          ).trim(),
          'closed',
        );

        const invalidClose = await transition(
          IDS.lifecycleSite,
          IDS.invalidCloseEvent,
          2,
          'close',
        );
        assert.equal(invalidClose.response.status, 422);
        assert.equal(
          becomunaError(invalidClose.error)?.code,
          'invalid_precondition',
        );

        const reopenInput = [IDS.reopenEvent, 2, 'reopen'] as const;
        const reopened = await transition(IDS.lifecycleSite, ...reopenInput);
        assert.equal(
          reopened.response.status,
          200,
          JSON.stringify(reopened.error),
        );
        assert.equal(text(reopened.data, 'status'), 'active');
        assert.equal(text(reopened.data, 'revision'), '3');
        const reopenReplay = await transition(
          IDS.lifecycleSite,
          ...reopenInput,
        );
        assert.equal(reopenReplay.response.status, 200);
        assert.deepEqual(reopenReplay.data, reopened.data);

        const invalidReopen = await transition(
          IDS.lifecycleSite,
          IDS.invalidReopenEvent,
          3,
          'reopen',
        );
        assert.equal(invalidReopen.response.status, 422);
        const staleClose = await transition(
          IDS.lifecycleSite,
          IDS.staleCloseEvent,
          2,
          'close',
        );
        assert.equal(staleClose.response.status, 409);
        assert.equal(
          becomunaError(staleClose.error)?.code,
          'conflict_revision',
        );

        await signIn('staff-a', IDS.org);
        const occupiedClose = await transition(
          IDS.site,
          IDS.occupiedCloseEvent,
          1,
          'close',
          IDS.org,
        );
        assert.equal(occupiedClose.response.status, 422);
        assert.equal(
          psql(
            DATABASE,
            `SELECT status FROM sites WHERE id = '${IDS.site}'`,
          ).trim(),
          'active',
        );

        const persisted = psql(
          DATABASE,
          `SELECT s.id || '|' || s.status || '|' || max(l.revision)
           FROM sites s JOIN institution_lifecycle_events l ON l.site_id=s.id
           WHERE s.id IN ('${IDS.lifecycleSite}', '${IDS.independentSite}')
           GROUP BY s.id, s.status ORDER BY s.id`,
        )
          .trim()
          .split('\n');
        assert.deepEqual(persisted, [
          `${IDS.lifecycleSite}|active|3`,
          `${IDS.independentSite}|active|1`,
        ]);
        assert.equal(
          psql(
            DATABASE,
            `SELECT count(*) FROM domain_events
             WHERE aggregate_type='site' AND aggregate_id='${IDS.lifecycleSite}'
               AND event_kind IN ('site.close','site.reopen')`,
          ).trim(),
          '2',
        );
        assert.equal(
          psql(
            DATABASE,
            `SELECT count(*) FROM domain_events WHERE id IN (
               '${IDS.invalidCloseEvent}', '${IDS.invalidReopenEvent}',
               '${IDS.staleCloseEvent}', '${IDS.deniedCloseEvent}',
               '${IDS.scopedDeniedCloseEvent}', '${IDS.occupiedCloseEvent}'
             )`,
          ).trim(),
          '0',
        );
        await signIn('staff-a', IDS.lifecycleOrganization);
        const independent = await readSite(IDS.independentSite);
        assert.equal(independent.response.status, 200);
        assert.equal(text(independent.data, 'status'), 'active');
        assert.equal(text(independent.data, 'revision'), '1');
      });

      await test('WS01-07 pending identity provisioning rejects active-account binding', async () => {
        await signIn('staff-a');
        const pendingPerson = 'f2000000-0000-4000-8000-000000000091';
        const pendingAccount = 'f2000000-0000-4000-8000-000000000092';
        const pendingContact = 'f2000000-0000-4000-8000-000000000094';
        const pendingIdentity = 'f2000000-0000-4000-8000-000000000095';
        const invited = await client.POST(
          '/api/v1/organizations/{organizationId}/invitations',
          {
            params: { path: { organizationId: IDS.org } },
            body: {
              assignmentId: 'f2000000-0000-4000-8000-000000000090',
              personId: pendingPerson,
              accountId: pendingAccount,
              grantId: 'f2000000-0000-4000-8000-000000000093',
              contactId: pendingContact,
              givenName: 'Pending',
              familyName: 'Bind',
              email: 'pending.bind@example.test',
              roleCode: 'teacher',
              scopeKind: 'operation',
              scopeId: IDS.operation,
            },
          },
        );
        assert.equal(invited.response.status, 201);
        const forged = await client.POST(
          '/api/v1/organizations/{organizationId}/identity-bindings',
          {
            params: { path: { organizationId: IDS.org } },
            body: {
              id: pendingIdentity,
              personId: pendingPerson,
              issuer: ISSUER,
              subject: 'pending-bind',
            } as never,
          },
        );
        assert.equal(forged.response.status, 400);
        assert.equal(
          psql(
            DATABASE,
            `SELECT count(*) FROM auth_identities WHERE account_id = '${pendingAccount}'`,
          ).trim(),
          '0',
        );
        const bound = await provisionIdentity({
          organizationId: IDS.org,
          personId: pendingPerson,
          identityId: pendingIdentity,
          subject: 'pending-bind',
          email: 'pending.bind@example.test',
        });
        assert.equal(bound.response.status, 201);
        assert.equal(text(bound.data, 'issuer'), ISSUER);
        assert.equal(text(bound.data, 'accountStatus'), 'active');
        const storedIdentity = () =>
          psql(
            DATABASE,
            `SELECT issuer || '|' || subject || '|' || account_id::text
             FROM auth_identities WHERE id = '${pendingIdentity}'`,
          ).trim();
        const storedVerification = () =>
          psql(
            DATABASE,
            `SELECT verified_at IS NOT NULL FROM person_contacts WHERE id = '${pendingContact}'`,
          ).trim();
        const identityBeforeReplay = storedIdentity();
        const verifiedBeforeReplay = storedVerification();
        assert.equal(
          identityBeforeReplay,
          `${ISSUER}|pending-bind|${pendingAccount}`,
        );
        assert.equal(verifiedBeforeReplay, 't');
        const replay = await provisionIdentity({
          organizationId: IDS.org,
          personId: pendingPerson,
          identityId: pendingIdentity,
          subject: 'pending-bind',
          email: 'pending.bind@example.test',
        });
        assert.equal(replay.response.status, 201);
        assert.equal(storedIdentity(), identityBeforeReplay);
        assert.equal(storedVerification(), verifiedBeforeReplay);
        assert.equal(
          psql(
            DATABASE,
            `SELECT count(*) FROM auth_identities WHERE account_id = '${pendingAccount}'`,
          ).trim(),
          '1',
        );
        const changed = await provisionIdentity({
          organizationId: IDS.org,
          personId: pendingPerson,
          identityId: pendingIdentity,
          subject: 'pending-bind-changed',
        });
        assert.equal(changed.response.status, 409);
        assert.equal(storedIdentity(), identityBeforeReplay);
        const secondIdentity = await provisionIdentity({
          organizationId: IDS.org,
          personId: pendingPerson,
          identityId: 'f2000000-0000-4000-8000-0000000000ae',
          subject: 'pending-bind-second',
        });
        assert.equal(secondIdentity.response.status, 404);
        assert.equal(storedIdentity(), identityBeforeReplay);
        assert.equal(
          psql(
            DATABASE,
            `SELECT count(*) FROM auth_identities WHERE account_id = '${pendingAccount}'`,
          ).trim(),
          '1',
        );
        const missingPerson = await provisionIdentity({
          organizationId: IDS.org,
          personId: 'f2000000-0000-4000-8000-0000000000c2',
          identityId: 'f2000000-0000-4000-8000-0000000000c3',
          subject: 'missing-person',
        });
        assert.equal(missingPerson.response.status, 404);
        assert.equal(
          psql(
            DATABASE,
            `SELECT count(*) FROM auth_identities WHERE subject = 'missing-person'`,
          ).trim(),
          '0',
        );

        const unmatchedContact = 'f2000000-0000-4000-8000-00000000009a';
        const unmatched = await client.POST(
          '/api/v1/organizations/{organizationId}/invitations',
          {
            params: { path: { organizationId: IDS.org } },
            body: {
              assignmentId: 'f2000000-0000-4000-8000-000000000096',
              personId: 'f2000000-0000-4000-8000-000000000097',
              accountId: 'f2000000-0000-4000-8000-000000000098',
              grantId: 'f2000000-0000-4000-8000-000000000099',
              contactId: unmatchedContact,
              givenName: 'Unmatched',
              familyName: 'Mail',
              email: 'unmatched.mail@example.test',
              roleCode: 'learner',
              scopeKind: 'operation',
              scopeId: IDS.operation,
            },
          },
        );
        assert.equal(unmatched.response.status, 201);
        const unmatchedBind = await provisionIdentity({
          organizationId: IDS.org,
          personId: 'f2000000-0000-4000-8000-000000000097',
          identityId: 'f2000000-0000-4000-8000-00000000009b',
          subject: 'unmatched-mail',
          email: 'other.mail@example.test',
        });
        assert.equal(unmatchedBind.response.status, 201);
        assert.equal(
          psql(
            DATABASE,
            `SELECT verified_at IS NULL FROM person_contacts WHERE id = '${unmatchedContact}'`,
          ).trim(),
          't',
        );
        const invitePending = async (input: {
          assignmentId: string;
          personId: string;
          accountId: string;
          grantId: string;
          contactId: string;
          email: string;
          givenName: string;
        }) =>
          client.POST('/api/v1/organizations/{organizationId}/invitations', {
            params: { path: { organizationId: IDS.org } },
            body: {
              ...input,
              familyName: 'Evidence',
              roleCode: 'learner',
              scopeKind: 'operation',
              scopeId: IDS.operation,
            },
          });
        assert.equal(
          (
            await invitePending({
              assignmentId: 'f2000000-0000-4000-8000-0000000000b0',
              personId: 'f2000000-0000-4000-8000-0000000000b1',
              accountId: 'f2000000-0000-4000-8000-0000000000b2',
              grantId: 'f2000000-0000-4000-8000-0000000000b3',
              contactId: 'f2000000-0000-4000-8000-0000000000b4',
              email: 'false.verified@example.test',
              givenName: 'False',
            })
          ).response.status,
          201,
        );
        assert.equal(
          (
            await provisionIdentity({
              organizationId: IDS.org,
              personId: 'f2000000-0000-4000-8000-0000000000b1',
              identityId: 'f2000000-0000-4000-8000-0000000000b5',
              subject: 'false-verified',
              email: 'false.verified@example.test',
              emailVerified: false,
            })
          ).response.status,
          201,
        );
        assert.equal(
          (
            await invitePending({
              assignmentId: 'f2000000-0000-4000-8000-0000000000b6',
              personId: 'f2000000-0000-4000-8000-0000000000b7',
              accountId: 'f2000000-0000-4000-8000-0000000000b8',
              grantId: 'f2000000-0000-4000-8000-0000000000b9',
              contactId: 'f2000000-0000-4000-8000-0000000000ba',
              email: 'absent.verified@example.test',
              givenName: 'Absent',
            })
          ).response.status,
          201,
        );
        assert.equal(
          (
            await provisionIdentity({
              organizationId: IDS.org,
              personId: 'f2000000-0000-4000-8000-0000000000b7',
              identityId: 'f2000000-0000-4000-8000-0000000000bb',
              subject: 'absent-verified',
              email: 'absent.verified@example.test',
              emailVerified: 'absent',
            })
          ).response.status,
          201,
        );
        assert.equal(
          psql(
            DATABASE,
            `SELECT count(*) FROM person_contacts
             WHERE id IN (
               'f2000000-0000-4000-8000-0000000000b4',
               'f2000000-0000-4000-8000-0000000000ba'
             ) AND verified_at IS NULL`,
          ).trim(),
          '2',
        );
        assert.equal(
          (
            await invitePending({
              assignmentId: 'f2000000-0000-4000-8000-0000000000bc',
              personId: 'f2000000-0000-4000-8000-0000000000bd',
              accountId: 'f2000000-0000-4000-8000-0000000000be',
              grantId: 'f2000000-0000-4000-8000-0000000000bf',
              contactId: 'f2000000-0000-4000-8000-0000000000c0',
              email: 'spaced.bind@example.test',
              givenName: 'Spaced',
            })
          ).response.status,
          201,
        );
        const spacedSubject = ' spaced-bind ';
        assert.equal(
          (
            await provisionIdentity({
              organizationId: IDS.org,
              personId: 'f2000000-0000-4000-8000-0000000000bd',
              identityId: 'f2000000-0000-4000-8000-0000000000c1',
              subject: spacedSubject,
            })
          ).response.status,
          201,
        );
        assert.equal(
          psql(
            DATABASE,
            `SELECT subject = ' spaced-bind ' FROM auth_identities WHERE id = 'f2000000-0000-4000-8000-0000000000c1'`,
          ).trim(),
          't',
        );
        const spaced = await signIn(spacedSubject);
        assert.equal(spaced?.personId, 'f2000000-0000-4000-8000-0000000000bd');
        await signIn('staff-a');

        const umaAccount = 'f1000000-0000-4000-8000-0000000000a7';
        const umaIdentities = () =>
          psql(
            DATABASE,
            `SELECT id::text || '|' || issuer || '|' || subject
             FROM auth_identities WHERE account_id = '${umaAccount}' ORDER BY id`,
          ).trim();
        const identityCount = () =>
          psql(DATABASE, `SELECT count(*) FROM auth_identities`).trim();
        const umaBefore = umaIdentities();
        const countBefore = identityCount();
        const assigned = await client.POST(
          '/api/v1/organizations/{organizationId}/role-assignments',
          {
            params: { path: { organizationId: IDS.org } },
            body: {
              assignmentId: 'f2000000-0000-4000-8000-00000000009c',
              personId: IDS.uma,
              roleCode: 'teacher',
              scopeKind: 'operation',
              scopeId: IDS.operation,
            },
          },
        );
        assert.equal(assigned.response.status, 201);
        const takeover = await provisionIdentity({
          organizationId: IDS.org,
          personId: IDS.uma,
          identityId: 'f2000000-0000-4000-8000-00000000009d',
          subject: 'uma-takeover',
        });
        assert.equal(takeover.response.status, 404);
        assert.equal(umaIdentities(), umaBefore);
        assert.equal(identityCount(), countBefore);
        assert.equal(
          psql(
            DATABASE,
            `SELECT status FROM accounts WHERE id = '${umaAccount}'`,
          ).trim(),
          'active',
        );
        const uma = await signIn('outsider');
        assert.equal(uma?.personId, IDS.uma);
      });

      await test('APP00 native platform administrator and invitation session', async () => {
        const platformLogin = await client.POST('/api/v1/auth/sessions', {
          headers: { 'X-Becomuna-Organization': IDS.harbor },
          body: {
            email: 'staff-a@example.invalid',
            accessCode: 'Becomuna-Dev-2026!',
          },
        });
        assert.equal(platformLogin.response.status, 201);
        assert.equal(platformLogin.data?.authenticationMethod, 'password');
        assert.ok(
          platformLogin.data?.workspace.roles.includes('platform_operator'),
        );
        const platformExpires = new Date(
          platformLogin.data?.expiresAt ?? 0,
        ).getTime();
        assert.ok(platformExpires > Date.now());
        assert.ok(platformExpires <= Date.now() + 8 * 60 * 60 * 1000 + 1_000);
        credentials.replace(platformLogin.data?.credential ?? '');

        const validatedPlatformSession = await client.GET(
          '/api/v1/auth/sessions/current',
        );
        assert.equal(validatedPlatformSession.response.status, 200);
        assert.equal(validatedPlatformSession.data?.personId, IDS.sam);

        const invited = await client.POST(
          '/api/v1/organizations/{organizationId}/invitations',
          {
            params: { path: { organizationId: IDS.org } },
            body: {
              assignmentId: 'f3000000-0000-4000-8000-000000000001',
              personId: 'f3000000-0000-4000-8000-000000000002',
              accountId: 'f3000000-0000-4000-8000-000000000003',
              grantId: 'f3000000-0000-4000-8000-000000000004',
              contactId: 'f3000000-0000-4000-8000-000000000005',
              givenName: 'Native',
              familyName: 'Registrar',
              email: 'native.registrar@example.test',
              roleCode: 'registrar',
              scopeKind: 'operation',
              scopeId: IDS.operation,
            },
          },
        );
        assert.equal(invited.response.status, 201);
        const invitationCode = invited.data?.invitationCode;
        assert.ok(invitationCode);
        const invitationExpires = new Date(
          invited.data?.invitationExpiresAt ?? 0,
        ).getTime();
        assert.ok(invitationExpires > Date.now());
        assert.ok(
          invitationExpires <= Date.now() + 7 * 24 * 60 * 60 * 1000 + 1_000,
        );

        const registration = await client.POST('/api/v1/auth/registrations', {
          body: {
            email: 'native.registrar@example.test',
            invitationCode,
            accessCode: 'Native-Registrar-2026!',
          },
        });
        assert.equal(registration.response.status, 201);
        assert.equal(registration.data?.authenticationMethod, 'password');
        assert.ok(registration.data?.expiresAt);
        credentials.replace(registration.data?.credential ?? '');

        const registeredSession = await client.GET(
          '/api/v1/auth/sessions/current',
        );
        assert.equal(registeredSession.response.status, 200);
        assert.equal(
          registeredSession.data?.personId,
          'f3000000-0000-4000-8000-000000000002',
        );
        const pending = await client.GET('/api/v1/me/role-invitations', {
          params: { query: { limit: 1 } },
        });
        assert.equal(pending.response.status, 200);
        assert.equal(pending.data?.nextCursor, null);
        assert.deepEqual(
          pending.data?.items.map((item) => [
            item.assignmentId,
            item.roleCode,
            item.organizationId,
            item.scopeKind,
            item.scopeId,
          ]),
          [
            [
              invited.data?.assignmentId,
              'registrar',
              IDS.org,
              'operation',
              IDS.operation,
            ],
          ],
        );
        const accepted = await client.POST(
          '/api/v1/role-assignments/{assignmentId}/acceptance',
          {
            params: {
              path: {
                assignmentId: 'f3000000-0000-4000-8000-000000000001',
              },
            },
          },
        );
        assert.equal(accepted.response.status, 200);

        const afterAcceptance = await client.GET('/api/v1/me/role-invitations');
        assert.equal(afterAcceptance.response.status, 200);
        assert.deepEqual(afterAcceptance.data, { items: [], nextCursor: null });

        const directory = await client.GET(
          '/api/v1/organizations/{organizationId}/people',
          { params: { path: { organizationId: IDS.org } } },
        );
        assert.equal(directory.response.status, 200);
        assert.ok(
          directory.data?.items.some(
            (row) =>
              text(row, 'personId') === 'f3000000-0000-4000-8000-000000000002',
          ),
        );

        const deniedLogin = await client.POST('/api/v1/auth/sessions', {
          body: {
            email: 'disabled-user@example.invalid',
            accessCode: 'Becomuna-Dev-2026!',
          },
        });
        assert.equal(deniedLogin.response.status, 401);

        await client.DELETE('/api/v1/auth/sessions/current');
        credentials.replace('');
        const revokedSession = await client.GET(
          '/api/v1/auth/sessions/current',
        );
        assert.equal(revokedSession.response.status, 401);
        const reusableLogin = await client.POST('/api/v1/auth/sessions', {
          body: {
            email: 'native.registrar@example.test',
            accessCode: 'Native-Registrar-2026!',
          },
        });
        assert.equal(reusableLogin.response.status, 201);
        credentials.replace(reusableLogin.data?.credential ?? '');
        const email = 'native.registrar@example.test';
        const issueCode = async (
          purpose: 'sign-in' | 'reset',
          destination = email,
        ) => {
          const sent = await client.POST('/api/v1/auth/email-codes', {
            body: { email: destination, purpose },
          });
          assert.equal(sent.response.status, 202);
          const challengeId = sent.data?.challengeId;
          assert.ok(challengeId);
          assert.deepEqual(Object.keys(sent.data ?? {}), ['challengeId']);
          return {
            email: destination,
            challengeId,
            code: mailbox.get(challengeId) ?? '',
          };
        };
        assert.equal(
          (await issueCode('reset', 'unknown@example.test')).code,
          '',
        );
        const replaced = await issueCode('sign-in');
        const latest = await issueCode('sign-in');
        assert.match(latest.code, /^[0-9]{8}$/);
        const enter = (body: typeof latest) =>
          client.POST('/api/v1/auth/email-sessions', { body });
        assert.equal((await enter(replaced)).response.status, 401);
        const concurrent = await Promise.all([enter(latest), enter(latest)]);
        assert.deepEqual(
          concurrent.map((r) => r.response.status).sort(),
          [201, 401],
        );
        const signedIn = concurrent.find((r) => r.data)?.data;
        assert.equal(signedIn?.authenticationMethod, 'email_otp');
        const reset = await issueCode('reset');
        assert.equal((await enter(reset)).response.status, 401);
        const accessCode = 'Replacement-Registrar-2026!';
        const change = () =>
          client.POST('/api/v1/auth/password-resets', {
            body: { ...reset, accessCode },
          });
        assert.equal((await change()).data?.reset, true);
        assert.equal((await change()).response.status, 401);
        for (const prior of [
          reusableLogin.data?.credential,
          signedIn?.credential,
        ]) {
          assert.ok(prior);
          credentials.replace(prior);
          assert.equal(
            (await client.GET('/api/v1/auth/sessions/current')).response.status,
            401,
          );
        }
        credentials.replace('');
        const login = (password: string) =>
          client.POST('/api/v1/auth/sessions', {
            body: { email, accessCode: password },
          });
        assert.equal(
          (await login('Native-Registrar-2026!')).response.status,
          401,
        );
        assert.equal((await login(accessCode)).response.status, 201);
      });

      await test('WS01-09 staff invitation withdrawal is scoped, atomic, and replay-safe', async () => {
        await signIn('staff-a', IDS.harbor);
        const invitationId = (group: string, offset: number) =>
          `f4000000-0000-4000-8000-00000000${group}0${offset}`;
        const createInvitation = (
          group: string,
          email: string,
          roleCode: 'registrar' | 'teacher' = 'registrar',
        ) =>
          client.POST('/api/v1/organizations/{organizationId}/invitations', {
            params: { path: { organizationId: IDS.org } },
            body: {
              assignmentId: invitationId(group, 1),
              personId: invitationId(group, 2),
              accountId: invitationId(group, 3),
              grantId: invitationId(group, 4),
              contactId: invitationId(group, 5),
              givenName: 'Invitation',
              familyName: `Case ${group}`,
              email,
              roleCode,
              scopeKind: 'operation',
              scopeId: IDS.operation,
            },
          });
        const withdrawInvitation = (
          group: string,
          id: string,
          assignmentId = invitationId(group, 1),
        ) =>
          client.POST(
            '/api/v1/organizations/{organizationId}/invitations/{invitationId}/withdrawal',
            {
              params: { path: { organizationId: IDS.org, invitationId: id } },
              body: { assignmentId },
            },
          );

        const invitationHistory = (cursor?: string) =>
          client.GET('/api/v1/organizations/{organizationId}/invitations', {
            params: {
              path: { organizationId: IDS.org },
              query: { limit: 99, ...(cursor ? { cursor } : {}) },
            },
          });
        const readInvitation = async (id: string) => {
          let cursor: string | undefined;
          for (let page = 0; page < 100; page += 1) {
            const history = await invitationHistory(cursor);
            assert.equal(history.response.status, 200);
            const row = history.data?.items.find(
              (item) => text(item, 'invitationId') === id,
            );
            if (row) {
              assert.equal('invitationCode' in row, false);
              assert.equal('tokenDigest' in row, false);
              return row;
            }
            cursor = history.data?.nextCursor ?? undefined;
            if (!cursor) break;
          }
          assert.fail(`Invitation ${id} was not visible in scoped history.`);
        };

        const first = await createInvitation(
          '01',
          'withdraw.registrar@example.test',
        );
        const independent = await createInvitation(
          '02',
          'independent.registrar@example.test',
        );
        assert.equal(first.response.status, 201);
        assert.equal(independent.response.status, 201);
        const firstId = text(first.data, 'invitationId');
        const independentId = text(independent.data, 'invitationId');
        assert.notEqual(firstId, independentId);
        assert.notEqual(firstId, invitationId('01', 1));
        assert.equal(
          psql(
            DATABASE,
            `SELECT role_assignment_id FROM native_access_invitations
              WHERE id = '${firstId}'`,
          ).trim(),
          invitationId('01', 1),
        );
        const firstCode = text(first.data, 'invitationCode');

        await signIn('teacher-b');
        const crossTenantHistory = await invitationHistory();
        assert.equal(crossTenantHistory.response.status, 404);
        const crossTenant = await withdrawInvitation('01', firstId);
        assert.equal(crossTenant.response.status, 404);
        await signIn('teacher-a', IDS.harbor);
        const sameOrganizationNonManagerHistory = await invitationHistory();
        assert.equal(sameOrganizationNonManagerHistory.response.status, 404);
        const sameOrganizationNonManager = await withdrawInvitation(
          '01',
          firstId,
        );
        assert.equal(sameOrganizationNonManager.response.status, 404);
        await signIn('staff-a', IDS.harbor);
        const invitedHistory = await readInvitation(firstId);
        assert.equal(invitedHistory.state, 'invited');
        assert.equal(
          text(invitedHistory, 'assignmentId'),
          invitationId('01', 1),
        );
        const mismatched = await withdrawInvitation('02', firstId);
        assert.equal(mismatched.response.status, 404);
        assert.equal(
          psql(
            DATABASE,
            `SELECT count(*) FROM native_access_invitations i
             JOIN role_assignments r ON r.person_id = i.person_id
             WHERE i.id IN ('${firstId}', '${independentId}')
               AND (i.revoked_at IS NOT NULL OR r.revoked_at IS NOT NULL)`,
          ).trim(),
          '0',
        );

        const originalReissue = await createInvitation(
          '05',
          'reissue.registrar@example.test',
        );
        const reissued = await createInvitation(
          '05',
          'reissue.registrar@example.test',
        );
        assert.equal(originalReissue.response.status, 201);
        assert.equal(reissued.response.status, 201);
        const originalReissueId = text(originalReissue.data, 'invitationId');
        const reissuedId = text(reissued.data, 'invitationId');
        assert.notEqual(originalReissueId, reissuedId);
        assert.equal(
          text(reissued.data, 'assignmentId'),
          invitationId('05', 1),
        );
        assert.equal(
          (await readInvitation(originalReissueId)).state,
          'superseded',
        );
        assert.equal((await readInvitation(reissuedId)).state, 'invited');

        const external = await createInvitation(
          '06',
          'external.acceptance@example.test',
        );
        assert.equal(external.response.status, 201);
        const externalId = text(external.data, 'invitationId');
        const externalBinding = await provisionIdentity({
          organizationId: IDS.org,
          personId: invitationId('06', 2),
          identityId: invitationId('06', 6),
          subject: 'external-invitation-acceptance',
        });
        assert.equal(externalBinding.response.status, 201);
        await signIn('external-invitation-acceptance');
        const externalAcceptance = await client.POST(
          '/api/v1/role-assignments/{assignmentId}/acceptance',
          {
            params: { path: { assignmentId: invitationId('06', 1) } },
          },
        );
        assert.equal(externalAcceptance.response.status, 200);
        await signIn('staff-a', IDS.harbor);
        const externalHistory = await readInvitation(externalId);
        assert.equal(externalHistory.state, 'accepted');
        assert.equal(externalHistory.acceptedAt, null);

        const samePersonAssignmentId = invitationId('04', 1);
        psql(
          DATABASE,
          `INSERT INTO role_assignments
             (id, person_id, role_id, scope_id, valid_from)
           SELECT '${samePersonAssignmentId}', person_id, role_id, scope_id,
                  'infinity'::timestamptz
             FROM role_assignments WHERE id = '${invitationId('01', 1)}'`,
        );
        const samePersonMismatch = await withdrawInvitation(
          '01',
          firstId,
          samePersonAssignmentId,
        );
        assert.equal(samePersonMismatch.response.status, 404);
        assert.equal(
          psql(
            DATABASE,
            `SELECT count(*) FROM native_access_invitations i
             JOIN role_assignments r ON r.id IN (
               '${invitationId('01', 1)}', '${samePersonAssignmentId}')
             WHERE i.id = '${firstId}' AND i.revoked_at IS NULL
               AND r.revoked_at IS NULL`,
          ).trim(),
          '2',
        );

        const withdrawn = await withdrawInvitation('01', firstId);
        assert.equal(withdrawn.response.status, 200);
        assert.equal(withdrawn.data?.state, 'withdrawn');
        assert.equal(
          text(withdrawn.data, 'assignmentId'),
          invitationId('01', 1),
        );
        const withdrawnAt = text(withdrawn.data, 'withdrawnAt');
        const persistedWithdrawal = psql(
          DATABASE,
          `SELECT i.revoked_at::text || '|' || r.revoked_at::text
             FROM native_access_invitations i
             JOIN role_assignments r ON r.id = '${invitationId('01', 1)}'
            WHERE i.id = '${firstId}' AND i.revoked_at = r.revoked_at
              AND i.withdrawn_at = i.revoked_at`,
        ).trim();
        assert.match(persistedWithdrawal, /^.+\|.+$/);
        assert.equal(
          psql(
            DATABASE,
            `SELECT CASE WHEN revoked_at IS NULL THEN 't' ELSE 'f' END
              FROM role_assignments WHERE id = '${samePersonAssignmentId}'`,
          ).trim(),
          't',
        );
        assert.equal(
          psql(
            DATABASE,
            `SELECT CASE WHEN i.revoked_at IS NULL AND r.revoked_at IS NULL
                     THEN 't' ELSE 'f' END
               FROM native_access_invitations i, role_assignments r
              WHERE i.id = '${independentId}' AND r.id = '${invitationId('02', 1)}'`,
          ).trim(),
          't',
        );

        await signIn('staff-a', IDS.harbor);
        const withdrawnHistory = await readInvitation(firstId);
        assert.equal(withdrawnHistory.state, 'withdrawn');
        assert.equal(withdrawnHistory.withdrawnAt, withdrawnAt);
        assert.equal((await readInvitation(independentId)).state, 'invited');

        const roleOnlyRevocation = await client.POST(
          '/api/v1/role-assignments/{assignmentId}/revocation',
          {
            params: { path: { assignmentId: invitationId('02', 1) } },
            headers: { 'X-Becomuna-Organization': IDS.org },
          },
        );
        assert.equal(roleOnlyRevocation.response.status, 200);
        const completedWithdrawal = await withdrawInvitation(
          '02',
          independentId,
        );
        assert.equal(completedWithdrawal.response.status, 200);
        assert.equal(
          psql(
            DATABASE,
            `SELECT CASE WHEN i.revoked_at IS NOT NULL AND r.revoked_at IS NOT NULL
                     AND i.withdrawn_at = i.revoked_at
                     AND r.revoked_at <= i.revoked_at
                     THEN 't' ELSE 'f' END
               FROM native_access_invitations i, role_assignments r
              WHERE i.id = '${independentId}' AND r.id = '${invitationId('02', 1)}'`,
          ).trim(),
          't',
        );

        const replay = await withdrawInvitation('01', firstId);
        assert.equal(replay.response.status, 200);
        assert.equal(replay.data?.withdrawnAt, withdrawnAt);
        assert.equal(
          psql(
            DATABASE,
            `SELECT i.revoked_at::text || '|' || r.revoked_at::text
               FROM native_access_invitations i
               JOIN role_assignments r ON r.id = '${invitationId('01', 1)}'
              WHERE i.id = '${firstId}'`,
          ).trim(),
          persistedWithdrawal,
        );
        const redeemedAfterWithdrawal = await client.POST(
          '/api/v1/auth/registrations',
          {
            body: {
              email: 'withdraw.registrar@example.test',
              invitationCode: firstCode,
              accessCode: 'Withdrawn-Registrar-2026!',
            },
          },
        );
        assert.equal(redeemedAfterWithdrawal.response.status, 401);

        const corrected = await createInvitation(
          '03',
          'withdraw.registrar@example.test',
          'teacher',
        );
        assert.equal(corrected.response.status, 201);
        const correctedId = text(corrected.data, 'invitationId');
        assert.notEqual(correctedId, firstId);
        const acceptedCorrection = await client.POST(
          '/api/v1/auth/registrations',
          {
            body: {
              email: 'withdraw.registrar@example.test',
              invitationCode: text(corrected.data, 'invitationCode'),
              accessCode: 'Corrected-Teacher-2026!',
            },
          },
        );
        assert.equal(acceptedCorrection.response.status, 201);
        await signIn('staff-a', IDS.harbor);
        const withdrawAccepted = await withdrawInvitation('03', correctedId);
        assert.equal(withdrawAccepted.response.status, 422);
        assert.equal(
          psql(
            DATABASE,
            `SELECT CASE WHEN i.accepted_at IS NOT NULL AND i.revoked_at IS NULL
                     AND i.withdrawn_at IS NULL AND r.revoked_at IS NULL
                     THEN 't' ELSE 'f' END
               FROM native_access_invitations i, role_assignments r
              WHERE i.id = '${correctedId}' AND r.id = '${invitationId('03', 1)}'`,
          ).trim(),
          't',
        );
        assert.equal((await readInvitation(correctedId)).state, 'accepted');
        assert.equal((await readInvitation(firstId)).state, 'withdrawn');
        assert.equal((await readInvitation(independentId)).state, 'withdrawn');
        assert.equal(
          psql(
            DATABASE,
            `SELECT count(*) FROM native_access_invitations
              WHERE id IN ('${firstId}', '${correctedId}', '${independentId}')`,
          ).trim(),
          '3',
        );
      });

      await test('Permanent ecosystem SDK acceptance', async () => {
        const seed = fileURLToPath(
          new URL(
            '../../../../packages/database/schema/seed_synthetic_ecosystem.sql',
            import.meta.url,
          ),
        );
        psql(DATABASE, '', seed);
        psql(DATABASE, '', seed);
        const read = (sql: string) => psql(DATABASE, sql).trim();
        const pending = read(`SELECT count(*) FROM role_assignments
          WHERE id::text LIKE '10000007-%' AND valid_from='infinity'`);
        assert.equal(pending, '8');
        const calendars = read(`SELECT count(*) FROM calendars
          WHERE operation_id::text LIKE '10000000-%'`);
        assert.equal(calendars, '4');
        const calendarZones = read(`SELECT count(*) FROM calendars c
          JOIN operation_sites os ON os.operation_id=c.operation_id
          JOIN sites s ON s.id=os.site_id
          WHERE c.operation_id::text LIKE '10000000-%'
            AND c.timezone=s.timezone`);
        assert.equal(calendarZones, '4');
        // Only the first identity is a disposable fixture prerequisite. All
        // other bindings and consequential transitions use the real API.
        const admin = '10000000-0000-4000-8000-000000001009';
        const account = '10000003-0000-4000-8000-000000001009';
        psql(
          DATABASE,
          `BEGIN;
           INSERT INTO auth_identities(id,account_id,issuer,subject)
           VALUES ('10000008-0000-4000-8000-000000001009','${account}','${ISSUER}','permanent-admin');
           UPDATE accounts SET status='active' WHERE id='${account}';
           COMMIT;`,
        );
        const session = await signIn('permanent-admin');
        assert.equal(session?.personId, admin);
        const accept = async (assignmentId: string) => {
          const response = await client.POST(
            '/api/v1/role-assignments/{assignmentId}/acceptance',
            { params: { path: { assignmentId } } },
          );
          assert.equal(response.response.status, 200);
          assert.equal(response.data?.state, 'active');
        };
        await accept('10000006-0000-4000-8000-000000001009');
        for (const suffix of ['11', '12', '13', '14', '15', '16', '17', '18']) {
          await accept(`10000007-0000-4000-8000-0000000000${suffix}`);
        }
        const unrelated = '10000000-0000-4000-8000-000000000099';
        const forbidden = await client.GET(
          '/api/v1/organizations/{organizationId}',
          { params: { path: { organizationId: unrelated } } },
        );
        assert.equal(forbidden.response.status, 404);
        const people = [
          ['1001', '13', 'learner'],
          ['1002', '14', 'school-learner'],
          ['1003', '13', 'teacher'],
          ['1004', '13', 'facilitator'],
          ['1005', '13', 'guardian'],
          ['1006', '13', 'registrar'],
          ['1007', '13', 'site-leader'],
          ['1008', '16', 'partner'],
        ] as const;
        const orgPrefix = '10000000-0000-4000-8000-0000000000';
        for (const [suffix, organization, name] of people) {
          const organizationId = `${orgPrefix}${organization}`;
          const personId = `10000000-0000-4000-8000-00000000${suffix}`;
          const subject = `permanent-${name}`;
          await signIn('permanent-admin', organizationId);
          const bound = await provisionIdentity({
            organizationId,
            personId,
            identityId: `10000008-0000-4000-8000-00000000${suffix}`,
            subject,
          });
          assert.equal(bound.response.status, 201, name);
          const persona = await signIn(subject);
          assert.equal(persona?.personId, personId);
          await accept(`10000006-0000-4000-8000-00000000${suffix}`);
        }
        await signIn('permanent-registrar');
        const body = {
          operationId: '10000000-0000-4000-8000-000000003001',
          programTitle: 'Synthetic AI digital skills',
          offeringTitle: 'Synthetic community workshop',
          description: 'Fictional noncredit community learning.',
          revision: 1,
          creditEligible: false,
          idempotencyKey: 'permanent-ecosystem-publication-v1',
        };
        const published = await client.POST('/api/v1/offerings/publications', {
          body,
        });
        assert.equal(published.response.status, 200);
        assert.equal(published.data?.versionState, 'published');
        assert.equal(published.data?.creditEligible, false);
        const replay = await client.POST('/api/v1/offerings/publications', {
          body,
        });
        assert.deepEqual(replay.data, published.data);
        const changed = await client.POST('/api/v1/offerings/publications', {
          body: { ...body, creditEligible: true },
        });
        assert.equal(changed.response.status, 409);
        const programs = read(`SELECT count(*) FROM programs
          WHERE title='Synthetic AI digital skills'`);
        assert.equal(programs, '1');
        // Exercise institutional authorization before any class can be placed.
        const harbor = `${orgPrefix}13`;
        const launchPath = {
          organizationId: harbor,
          operationId: body.operationId,
          siteId: '10000000-0000-4000-8000-000000002001',
        };
        const headers = { 'X-Becomuna-Organization': harbor };
        await signIn('permanent-admin', harbor);
        const qualification = await client.POST(
          '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/qualifications',
          {
            params: { path: launchPath },
            headers,
            body: {
              code: 'synthetic_intro',
              title: 'Synthetic introductory workshop qualification',
              purpose: 'base',
              surveyVersionId: null,
              requirementVersionIds: [],
              idempotencyKey: 'ecosystem-intro-qualification',
            },
          },
        );
        assert.equal(qualification.response.status, 200);
        const qualificationVersionId = text(qualification.data, 'versionId');
        const application = await client.POST(
          '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/qualification-applications',
          {
            params: { path: launchPath },
            headers,
            body: {
              versionId: qualificationVersionId,
              responseId: null,
              deploymentId: null,
              previousApplicationId: null,
              idempotencyKey: 'ecosystem-intro-qualification-application',
            },
          },
        );
        assert.equal(application.response.status, 200);
        const qualificationPath = {
          ...launchPath,
          applicationId: text(application.data, 'id'),
        };
        const submission = await client.POST(
          '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/qualification-applications/{applicationId}/submission',
          { params: { path: qualificationPath }, headers },
        );
        assert.equal(submission.response.status, 200);
        // An organization cannot approve its own launch (0183): approval needs
        // approve_site_launch, which platform operators hold. The fixture makes
        // this administrator a platform operator in their organization.
        psql(
          DATABASE,
          `INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from)
           SELECT gen_random_uuid(),'${admin}',r.id,e.id,now()-interval '1 minute'
           FROM roles r, entity_refs e
           WHERE r.code='platform_operator' AND e.kind='organization'
             AND e.organization_id='${launchPath.organizationId}'`,
        );
        const approved = await client.POST(
          '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/qualification-applications/{applicationId}/decision',
          {
            params: { path: qualificationPath },
            headers,
            body: {
              decision: 'approved',
              conditions: {},
              conditionRequirementIds: [],
              evidenceIds: [],
              supersedesId: null,
              validTo: null,
              idempotencyKey: 'ecosystem-intro-qualification-approved',
            },
          },
        );
        assert.equal(approved.response.status, 200);
        const authorization = await client.POST(
          '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/operating-authorizations',
          {
            params: { path: launchPath },
            headers,
            body: {
              jurisdictionId: null,
              kind: 'institutional',
              deploymentId: null,
              qualificationDecisionId: text(approved.data, 'id'),
              validTo: null,
              idempotencyKey: 'ecosystem-intro-authorization',
            },
          },
        );
        assert.equal(authorization.response.status, 200);
        const authorizationId = text(authorization.data, 'id');
        await signIn('permanent-registrar', harbor);
        const startsAt = new Date(Date.now() - 3600000).toISOString();
        const endsAt = new Date(Date.now() + 30 * 86400000).toISOString();
        const deployed = await client.POST('/api/v1/deployments', {
          body: {
            operationId: body.operationId,
            offeringVersionId: text(published.data, 'offeringVersionId'),
            authorizationId,
            name: 'Synthetic introductory workshop deployment',
            startsAt,
            endsAt,
            idempotencyKey: 'ecosystem-intro-deployment',
          },
        });
        assert.equal(deployed.response.status, 200);
        const deploymentId = text(deployed.data, 'deploymentId');
        const placed = await client.POST('/api/v1/classes', {
          body: {
            deploymentId,
            title: 'Synthetic self-paced workshop',
            deliveryMode: 'self_paced',
            sessionCount: 0,
            idempotencyKey: 'ecosystem-intro-class',
          },
        });
        assert.equal(placed.response.status, 200);
        const classId = text(placed.data, 'classId');
        assert.equal(
          read(`SELECT count(*) FROM entity_refs
            WHERE kind='class' AND class_id='${classId}'`),
          '1',
        );
        const registration = await client.POST(
          '/api/v1/classes/{classId}/registration',
          {
            params: { path: { classId } },
            body: {
              open: true,
              audience: 'open',
              idempotencyKey: 'ecosystem-intro-registration',
            },
          },
        );
        assert.equal(registration.response.status, 200);
        const learnerId = '10000000-0000-4000-8000-000000001001';
        await signIn('permanent-learner', harbor);
        const admission = await client.POST('/api/v1/applications', {
          body: {
            deploymentId,
            personId: learnerId,
            idempotencyKey: 'ecosystem-intro-admission',
          },
        });
        assert.equal(admission.response.status, 200);
        await signIn('permanent-registrar', harbor);
        const decision = await client.POST(
          '/api/v1/applications/{applicationId}/decisions',
          {
            params: {
              path: { applicationId: text(admission.data, 'applicationId') },
            },
            body: {
              decision: 'admit',
              reason: 'Eligible synthetic community learner.',
              idempotencyKey: 'ecosystem-intro-admit',
            },
          },
        );
        assert.equal(decision.response.status, 200);
        await signIn('permanent-learner', harbor);
        const enrollmentBody = {
          personId: learnerId,
          classId,
          creditMode: 'noncredit' as const,
          admissionOfferId: text(decision.data, 'offerId'),
          idempotencyKey: 'ecosystem-intro-enroll',
        };
        const enrolled = await client.POST('/api/v1/class-enrollments', {
          body: enrollmentBody,
        });
        assert.equal(enrolled.response.status, 200);
        const enrollmentId = text(enrolled.data, 'classEnrollmentId');
        // A separate scheduled class uses the provisioned operation calendar.
        await signIn('permanent-registrar', harbor);
        const scheduled = await client.POST('/api/v1/classes', {
          body: {
            deploymentId,
            title: 'Synthetic facilitated workshop',
            deliveryMode: 'facilitated',
            capacity: 12,
            startsAt,
            endsAt,
            sessionCount: 4,
            idempotencyKey: 'ecosystem-intro-scheduled-class',
          },
        });
        assert.equal(scheduled.response.status, 200);
        const scheduledId = text(scheduled.data, 'classId');
        const sessions = read(`SELECT count(*) FROM class_sessions cs
          JOIN calendar_events e ON e.id=cs.event_id
          JOIN calendars c ON c.id=e.calendar_id
          WHERE cs.class_id='${scheduledId}'
            AND c.operation_id='${body.operationId}'
            AND c.timezone='America/Los_Angeles'`);
        assert.equal(sessions, '4');
        // A closure day cancels the class sessions that start in it.
        const closureDay =
          read(`SELECT (min(e.starts_at) AT TIME ZONE 'America/Los_Angeles')::date
          FROM class_sessions cs JOIN calendar_events e ON e.id=cs.event_id
          WHERE cs.class_id='${scheduledId}' AND e.starts_at>now()`);
        const sessionsOnDay = read(`SELECT count(*) FROM class_sessions cs
          JOIN calendar_events e ON e.id=cs.event_id
          WHERE cs.class_id='${scheduledId}' AND e.starts_at>now()
            AND (e.starts_at AT TIME ZONE 'America/Los_Angeles')::date='${closureDay}'`);
        const closureId = '1000000c-0000-4000-8000-000000001120';
        const closureBody = {
          operationId: body.operationId,
          name: 'Synthetic snow day',
          kind: 'weather' as const,
          startsOn: closureDay,
          endsOn: closureDay,
          timezone: 'America/Los_Angeles',
        };
        const closurePath = { params: { path: { closureId } } };
        const declared = await client.PUT(
          '/api/v1/school-closures/{closureId}',
          {
            ...closurePath,
            body: closureBody,
          },
        );
        assert.equal(
          declared.response.status,
          200,
          JSON.stringify(declared.error),
        );
        assert.equal(declared.data?.cancelledSessions, Number(sessionsOnDay));
        assert.ok(Number(sessionsOnDay) >= 1);
        const declaredReplay = await client.PUT(
          '/api/v1/school-closures/{closureId}',
          { ...closurePath, body: closureBody },
        );
        assert.deepEqual(declaredReplay.data, declared.data);
        const declaredConflict = await client.PUT(
          '/api/v1/school-closures/{closureId}',
          {
            ...closurePath,
            body: { ...closureBody, kind: 'holiday' as const },
          },
        );
        assert.equal(declaredConflict.response.status, 409);
        assert.equal(
          read(`SELECT count(*) FROM class_sessions cs
            JOIN calendar_events e ON e.id=cs.event_id
            WHERE cs.class_id='${scheduledId}' AND cs.state='cancelled'
              AND e.state='cancelled'`),
          sessionsOnDay,
        );
        const schoolCalendar = await client.GET('/api/v1/school-calendar', {
          params: {
            query: {
              operationId: body.operationId,
              from: closureDay,
              to: closureDay,
            },
          },
        });
        assert.equal(schoolCalendar.response.status, 200);
        assert.ok(
          schoolCalendar.data?.items.some(
            (item) => item.id === closureId && item.kind === 'closure',
          ),
        );
        await signIn('permanent-learner', harbor);
        const learnerClosure = await client.PUT(
          '/api/v1/school-closures/{closureId}',
          {
            params: {
              path: { closureId: '1000000c-0000-4000-8000-000000001121' },
            },
            body: closureBody,
          },
        );
        assert.ok([403, 404].includes(learnerClosure.response.status));
        const closureDayStart = new Date(`${closureDay}T00:00:00Z`);
        const learnerCalendar = await client.GET('/api/v1/me/calendar', {
          params: {
            query: {
              startsAt: new Date(
                closureDayStart.getTime() - 86400000,
              ).toISOString(),
              endsAt: new Date(
                closureDayStart.getTime() + 3 * 86400000,
              ).toISOString(),
              limit: 99,
            },
          },
        });
        assert.equal(learnerCalendar.response.status, 200);
        assert.equal(
          learnerCalendar.data?.items.find((item) => item.id === closureId)
            ?.source,
          'closure',
        );
        await signIn('permanent-registrar', harbor);
        const withdrawn = await client.POST(
          '/api/v1/school-closures/{closureId}/withdrawal',
          closurePath,
        );
        assert.equal(
          withdrawn.response.status,
          200,
          JSON.stringify(withdrawn.error),
        );
        assert.equal(
          read(`SELECT state FROM calendar_events WHERE id='${closureId}'`),
          'cancelled',
        );
        await signIn('permanent-learner', harbor);
        const repeated = await client.POST('/api/v1/class-enrollments', {
          body: enrollmentBody,
        });
        assert.equal(repeated.response.status, 200);
        assert.deepEqual(repeated.data, enrolled.data);
        assert.equal(
          read(`SELECT credit_mode || ':' || state FROM class_enrollments
            WHERE id='${enrollmentId}'`),
          'noncredit:active',
        );
        assert.equal(
          read(`SELECT count(*) FROM class_sessions
            WHERE class_id='${classId}'`),
          '0',
        );
        assert.equal(
          read(`SELECT count(*) FROM operating_authorizations
            WHERE id='${authorizationId}' AND deployment_id IS NULL`),
          '1',
        );

        await test('WS01-10 personal calendar creation, invitations and readback stay independent', async () => {
          const secondLearnerId = '10000000-0000-4000-8000-000000001002';
          const teacherId = '10000000-0000-4000-8000-000000001003';
          const unrelatedPersonId = '10000000-0000-4000-8000-000000001010';
          const firstEventId = '1000000c-0000-4000-8000-000000001101';
          const secondEventId = '1000000c-0000-4000-8000-000000001102';
          const rejectedEventId = '1000000c-0000-4000-8000-000000001103';
          // Milo belongs to another seeded operation. This disposable profile is
          // the fixture prerequisite for sharing Harbor's scheduling context.
          psql(
            DATABASE,
            `INSERT INTO person_operation_profiles(id,person_id,operation_id,display_name)
             VALUES ('1000000c-0000-4000-8000-000000001102','${secondLearnerId}',
               '${body.operationId}','Milo Learner')
             ON CONFLICT(person_id,operation_id) DO UPDATE
               SET display_name=excluded.display_name;`,
          );
          const firstTitle = 'Ada independent planning';
          const firstBody = {
            operationId: body.operationId,
            title: `  ${firstTitle}  `,
            startsAt: new Date(Date.now() + 2 * 86400000).toISOString(),
            endsAt: new Date(Date.now() + 2 * 86400000 + 3600000).toISOString(),
            timezone: 'America/Los_Angeles',
            inviteePersonIds: [secondLearnerId, teacherId],
          };
          const secondBody = {
            ...firstBody,
            title: 'Ada independent reading',
            startsAt: new Date(Date.now() + 3 * 86400000).toISOString(),
            endsAt: new Date(Date.now() + 3 * 86400000 + 3600000).toISOString(),
            inviteePersonIds: [secondLearnerId],
          };
          await signIn('permanent-learner', harbor);
          const created = await client.PUT(
            '/api/v1/me/calendar/events/{eventId}',
            {
              params: { path: { eventId: firstEventId } },
              body: firstBody,
            },
          );
          assert.equal(
            created.response.status,
            200,
            JSON.stringify(created.error),
          );
          assert.equal(created.data?.id, firstEventId);
          assert.equal(created.data?.title, firstTitle);
          assert.equal(created.data?.organizerPersonId, learnerId);
          const organizerParticipants = created.data?.participants ?? [];
          assert.equal(organizerParticipants.length, 3);
          assert.deepEqual(
            organizerParticipants
              .map((participant) => participant.personId)
              .sort(),
            [learnerId, secondLearnerId, teacherId].sort(),
          );
          assert.equal(
            organizerParticipants.find(
              (participant) => participant.personId === learnerId,
            )?.personName,
            'Ada Learner',
          );
          assert.equal(
            organizerParticipants.find(
              (participant) => participant.personId === teacherId,
            )?.personName,
            'Grace Teacher',
          );
          const firstInvitation = organizerParticipants.find(
            (participant) => participant.personId === secondLearnerId,
          );
          assert.equal(firstInvitation?.responseState, 'invited');
          assert.equal(firstInvitation?.respondedAt, null);

          const creationReplay = await client.PUT(
            '/api/v1/me/calendar/events/{eventId}',
            {
              params: { path: { eventId: firstEventId } },
              body: firstBody,
            },
          );
          assert.equal(creationReplay.response.status, 200);
          assert.deepEqual(creationReplay.data, created.data);
          // Busy times: the organizer is busy; an invitee who has not
          // accepted is not. Nothing about the appointment is returned.
          const busy = await client.GET('/api/v1/me/calendar/busy', {
            params: {
              query: {
                operationId: body.operationId,
                personIds: [learnerId, secondLearnerId].join(','),
                startsAt: firstBody.startsAt,
                endsAt: firstBody.endsAt,
              },
            },
          });
          assert.equal(busy.response.status, 200, JSON.stringify(busy.error));
          assert.deepEqual(busy.data, { busyPersonIds: [learnerId] });
          const outsider = await client.GET('/api/v1/me/calendar/busy', {
            params: {
              query: {
                operationId: body.operationId,
                personIds: unrelatedPersonId,
                startsAt: firstBody.startsAt,
                endsAt: firstBody.endsAt,
              },
            },
          });
          assert.deepEqual(outsider.data, { busyPersonIds: [] });
          // Meeting links: https only, set by the organizer.
          const meetingPath = { params: { path: { eventId: firstEventId } } };
          const insecure = await client.PUT(
            '/api/v1/me/calendar/events/{eventId}/meeting-link',
            { ...meetingPath, body: { url: 'http://meet.example.test/ada' } },
          );
          assert.equal(insecure.response.status, 400);
          const linked = await client.PUT(
            '/api/v1/me/calendar/events/{eventId}/meeting-link',
            { ...meetingPath, body: { url: 'https://meet.example.test/ada' } },
          );
          assert.equal(
            linked.response.status,
            200,
            JSON.stringify(linked.error),
          );
          assert.equal(linked.data?.url, 'https://meet.example.test/ada');
          const organizerLink = await client.GET(
            '/api/v1/me/calendar/events/{eventId}/meeting-link',
            meetingPath,
          );
          assert.equal(organizerLink.data?.canEdit, true);
          const conflictingReplay = await client.PUT(
            '/api/v1/me/calendar/events/{eventId}',
            {
              params: { path: { eventId: firstEventId } },
              body: { ...firstBody, title: 'Conflicting replacement' },
            },
          );
          assert.equal(conflictingReplay.response.status, 409);
          assert.equal(
            read(
              `SELECT title FROM calendar_events WHERE id='${firstEventId}'`,
            ),
            firstTitle,
          );
          const crossTenant = await client.PUT(
            '/api/v1/me/calendar/events/{eventId}',
            {
              params: { path: { eventId: rejectedEventId } },
              body: { ...firstBody, inviteePersonIds: [unrelatedPersonId] },
            },
          );
          assert.equal(crossTenant.response.status, 404);
          assert.equal(
            read(
              `SELECT count(*) FROM calendar_events WHERE id='${rejectedEventId}'`,
            ),
            '0',
          );

          const secondCreated = await client.PUT(
            '/api/v1/me/calendar/events/{eventId}',
            {
              params: { path: { eventId: secondEventId } },
              body: secondBody,
            },
          );
          assert.equal(secondCreated.response.status, 200);
          assert.equal(secondCreated.data?.id, secondEventId);
          assert.notEqual(secondCreated.data?.id, created.data?.id);
          assert.equal(
            secondCreated.data?.calendarId,
            created.data?.calendarId,
          );
          const secondInvitation = secondCreated.data?.participants.find(
            (participant) => participant.personId === secondLearnerId,
          );
          assert.ok(firstInvitation && secondInvitation);
          assert.notEqual(secondInvitation.id, firstInvitation.id);

          await signIn('permanent-school-learner');
          const inviteeRead = await client.GET(
            '/api/v1/me/calendar/events/{eventId}',
            { params: { path: { eventId: firstEventId } } },
          );
          assert.equal(inviteeRead.response.status, 200);
          assert.deepEqual(
            (inviteeRead.data?.participants ?? [])
              .map((participant) => participant.personId)
              .sort(),
            [learnerId, secondLearnerId].sort(),
          );
          assert.equal(
            inviteeRead.data?.participants.some(
              (participant) => participant.personId === teacherId,
            ),
            false,
          );
          const accepted = await client.PUT(
            '/api/v1/me/calendar/events/{eventId}/response',
            {
              params: { path: { eventId: firstEventId } },
              body: { response: 'accepted' },
            },
          );
          assert.equal(accepted.response.status, 200);
          const acceptedInvitation = accepted.data?.participants.find(
            (participant) => participant.personId === secondLearnerId,
          );
          assert.equal(acceptedInvitation?.responseState, 'accepted');
          assert.ok(acceptedInvitation?.respondedAt);
          const acceptedReplay = await client.PUT(
            '/api/v1/me/calendar/events/{eventId}/response',
            {
              params: { path: { eventId: firstEventId } },
              body: { response: 'accepted' },
            },
          );
          assert.equal(acceptedReplay.response.status, 200);
          assert.deepEqual(acceptedReplay.data, accepted.data);
          const tentative = await client.PUT(
            '/api/v1/me/calendar/events/{eventId}/response',
            {
              params: { path: { eventId: firstEventId } },
              body: { response: 'tentative' },
            },
          );
          assert.equal(tentative.response.status, 200);
          const tentativeInvitation = tentative.data?.participants.find(
            (participant) => participant.personId === secondLearnerId,
          );
          assert.equal(tentativeInvitation?.responseState, 'tentative');
          assert.ok(tentativeInvitation?.respondedAt);
          assert.notEqual(
            tentativeInvitation.respondedAt,
            acceptedInvitation.respondedAt,
          );

          await signIn('permanent-school-learner');
          const inviteeLink = await client.GET(
            '/api/v1/me/calendar/events/{eventId}/meeting-link',
            { params: { path: { eventId: firstEventId } } },
          );
          assert.equal(inviteeLink.response.status, 200);
          assert.equal(inviteeLink.data?.url, 'https://meet.example.test/ada');
          assert.equal(inviteeLink.data?.canEdit, false);
          const inviteeChange = await client.PUT(
            '/api/v1/me/calendar/events/{eventId}/meeting-link',
            {
              params: { path: { eventId: firstEventId } },
              body: { url: null },
            },
          );
          assert.ok([403, 404].includes(inviteeChange.response.status));
          const freshRead = await client.GET(
            '/api/v1/me/calendar/events/{eventId}',
            { params: { path: { eventId: firstEventId } } },
          );
          assert.equal(freshRead.response.status, 200);
          assert.equal(
            freshRead.data?.participants.find(
              (participant) => participant.personId === secondLearnerId,
            )?.respondedAt,
            tentativeInvitation.respondedAt,
          );
          const secondAccepted = await client.PUT(
            '/api/v1/me/calendar/events/{eventId}/response',
            {
              params: { path: { eventId: secondEventId } },
              body: { response: 'accepted' },
            },
          );
          assert.equal(secondAccepted.response.status, 200);
          const firstUnchanged = await client.GET(
            '/api/v1/me/calendar/events/{eventId}',
            { params: { path: { eventId: firstEventId } } },
          );
          assert.equal(
            firstUnchanged.data?.participants.find(
              (participant) => participant.personId === secondLearnerId,
            )?.responseState,
            'tentative',
          );
          assert.equal(
            firstUnchanged.data?.participants.find(
              (participant) => participant.personId === secondLearnerId,
            )?.respondedAt,
            tentativeInvitation.respondedAt,
          );

          await signIn('permanent-registrar');
          const nonInvitee = await client.PUT(
            '/api/v1/me/calendar/events/{eventId}/response',
            {
              params: { path: { eventId: firstEventId } },
              body: { response: 'declined' },
            },
          );
          assert.equal(nonInvitee.response.status, 404);
          await signIn('permanent-school-learner');
          const listed = await client.GET('/api/v1/me/calendar', {
            params: {
              query: {
                startsAt: new Date(Date.now() - 60000).toISOString(),
                endsAt: new Date(Date.now() + 7 * 86400000).toISOString(),
                limit: 99,
              },
            },
          });
          assert.equal(
            listed.response.status,
            200,
            JSON.stringify(listed.error),
          );
          const personalItems = (listed.data?.items ?? []).filter((item) =>
            [firstEventId, secondEventId].includes(item.id),
          );
          assert.equal(personalItems.length, 2);
          const listedFirst = personalItems.find(
            (item) => item.id === firstEventId,
          );
          const listedSecond = personalItems.find(
            (item) => item.id === secondEventId,
          );
          assert.ok(listedFirst && listedSecond);
          assert.equal(listedFirst.source, 'personal');
          assert.equal(listedFirst.sourceId, firstEventId);
          assert.equal(listedFirst.calendarId, listedSecond.calendarId);
          assert.equal(listedFirst.organizerPersonId, learnerId);
          assert.ok(listedFirst.participantId);
          assert.equal(listedFirst.responseState, 'tentative');
          assert.equal(
            listedFirst.respondedAt,
            tentativeInvitation.respondedAt,
          );
          assert.equal(listedSecond.responseState, 'accepted');
          assert.equal(
            read(`SELECT count(*) FROM calendar_events
              WHERE id IN ('${firstEventId}','${secondEventId}')`),
            '2',
          );
          assert.equal(
            read(`SELECT string_agg(response_state,',' ORDER BY event_id)
              FROM calendar_participants
              WHERE person_id='${secondLearnerId}'
                AND event_id IN ('${firstEventId}','${secondEventId}')`),
            'tentative,accepted',
          );
          assert.equal(
            read(`SELECT count(*) FROM audit_events
              WHERE action='personal_calendar.event_created'
                AND object_id IN ('${firstEventId}','${secondEventId}')`),
            '2',
          );
          assert.equal(
            read(`SELECT count(*) FROM audit_events
              WHERE action='personal_calendar.invitation_responded'
                AND object_id IN ('${firstEventId}','${secondEventId}')`),
            '3',
          );

          // An appointment belongs to the person: no operation or selected
          // workspace, and an optional relation that shares it with nobody.
          await signIn('permanent-learner');
          const ownEventId = '1000000c-0000-4000-8000-000000001104';
          const ownPath = { params: { path: { eventId: ownEventId } } };
          const ownBody = {
            title: 'Ada own plan',
            startsAt: new Date(Date.now() + 5 * 86400000).toISOString(),
            endsAt: new Date(Date.now() + 5 * 86400000 + 3600000).toISOString(),
            timezone: 'Europe/Berlin',
            inviteePersonIds: [secondLearnerId],
          };
          const own = await client.PUT('/api/v1/me/calendar/events/{eventId}', {
            ...ownPath,
            body: ownBody,
          });
          assert.equal(own.response.status, 200, JSON.stringify(own.error));
          assert.equal(own.data?.operationId, null);
          assert.equal(own.data?.organizationId, null);
          assert.equal(own.data?.relatedTo, null);
          const relations = await client.GET('/api/v1/me/calendar/relations');
          const relatedClass = relations.data?.items.find(
            (item) => item.kind === 'class' && item.id === classId,
          );
          assert.ok(relatedClass, JSON.stringify(relations.data));
          const related = await client.PUT(
            '/api/v1/me/calendar/events/{eventId}',
            {
              ...ownPath,
              body: { ...ownBody, relatedTo: { kind: 'class', id: classId } },
            },
          );
          assert.deepEqual(related.data?.relatedTo, {
            kind: 'class',
            id: classId,
            label: relatedClass.label,
          });
          const unknownRelation = await client.PUT(
            '/api/v1/me/calendar/events/{eventId}',
            {
              params: { path: { eventId: rejectedEventId } },
              body: {
                ...ownBody,
                relatedTo: { kind: 'organization', id: IDS.unrelated },
              },
            },
          );
          assert.equal(unknownRelation.response.status, 404);
          const ownStranger = await client.PUT(
            '/api/v1/me/calendar/events/{eventId}',
            {
              params: { path: { eventId: rejectedEventId } },
              body: { ...ownBody, inviteePersonIds: [unrelatedPersonId] },
            },
          );
          assert.equal(ownStranger.response.status, 404);
          assert.equal(
            read(
              `SELECT count(*) FROM calendar_events WHERE id='${rejectedEventId}'`,
            ),
            '0',
          );
          const ownInvitees = await client.GET('/api/v1/me/calendar/invitees', {
            params: { query: { query: 'Milo' } },
          });
          assert.deepEqual(
            ownInvitees.data?.items.map((item) => item.personId),
            [secondLearnerId],
          );
          await signIn('permanent-school-learner');
          const ownInvited = await client.GET(
            '/api/v1/me/calendar/events/{eventId}',
            ownPath,
          );
          assert.equal(ownInvited.response.status, 200);
          await signIn('permanent-teacher');
          const ownHidden = await client.GET(
            '/api/v1/me/calendar/events/{eventId}',
            ownPath,
          );
          assert.equal(ownHidden.response.status, 404);

          // Repeating appointments are dated occurrences of one series.
          await signIn('permanent-learner', harbor);
          const seriesId = '1000000c-0000-4000-8000-000000001110';
          const seriesStart = new Date(
            Math.ceil((Date.now() + 4 * 86400000) / 60000) * 60000,
          );
          const seriesBody = {
            operationId: body.operationId,
            title: 'Ada weekly study',
            startsAt: seriesStart.toISOString(),
            endsAt: new Date(seriesStart.getTime() + 1800000).toISOString(),
            timezone: 'America/Los_Angeles',
            inviteePersonIds: [secondLearnerId],
            frequency: 'weekly' as const,
            interval: 1,
            count: 3,
          };
          const seriesPath = { params: { path: { seriesId } } };
          const createdSeries = await client.PUT(
            '/api/v1/me/calendar/series/{seriesId}',
            { ...seriesPath, body: seriesBody },
          );
          assert.equal(
            createdSeries.response.status,
            200,
            JSON.stringify(createdSeries.error),
          );
          const occurrences = createdSeries.data?.occurrences ?? [];
          assert.deepEqual(
            occurrences.map((item) => item.sequence),
            [1, 2, 3],
          );
          assert.equal(occurrences[0]?.startsAt, seriesBody.startsAt);
          const seriesReplay = await client.PUT(
            '/api/v1/me/calendar/series/{seriesId}',
            { ...seriesPath, body: seriesBody },
          );
          assert.deepEqual(seriesReplay.data, createdSeries.data);
          const seriesConflict = await client.PUT(
            '/api/v1/me/calendar/series/{seriesId}',
            { ...seriesPath, body: { ...seriesBody, count: 4 } },
          );
          assert.equal(seriesConflict.response.status, 409);
          const secondOccurrence = occurrences[1]?.eventId ?? '';
          const facts = await client.GET(
            '/api/v1/me/calendar/events/{eventId}/series',
            { params: { path: { eventId: secondOccurrence } } },
          );
          assert.equal(facts.response.status, 200, JSON.stringify(facts.error));
          assert.equal(facts.data?.sequence, 2);
          assert.equal(facts.data?.scheduledFollowing, 2);
          const noSeries = await client.GET(
            '/api/v1/me/calendar/events/{eventId}/series',
            { params: { path: { eventId: firstEventId } } },
          );
          assert.equal(noSeries.response.status, 404);
          // This and following: the second and third move an hour later.
          const secondStart = Date.parse(occurrences[1]?.startsAt ?? '');
          const changeBody = {
            title: 'Ada weekly study (later)',
            startsAt: new Date(secondStart + 3600000).toISOString(),
            endsAt: new Date(secondStart + 3600000 + 2700000).toISOString(),
          };
          const changedFollowing = await client.POST(
            '/api/v1/me/calendar/events/{eventId}/series-change',
            {
              params: { path: { eventId: secondOccurrence } },
              body: changeBody,
            },
          );
          assert.equal(
            changedFollowing.response.status,
            200,
            JSON.stringify(changedFollowing.error),
          );
          assert.equal(changedFollowing.data?.changed, 2);
          assert.equal(
            read(`SELECT string_agg(
                e.title||'@'||extract(epoch FROM e.starts_at-o_first.starts_at)::bigint/60||
                  '+'||extract(epoch FROM e.ends_at-e.starts_at)::bigint/60,
                ',' ORDER BY o.sequence)
              FROM calendar_series_occurrences o
              JOIN calendar_events e ON e.id=o.event_id
              CROSS JOIN (SELECT e1.starts_at FROM calendar_series_occurrences o1
                JOIN calendar_events e1 ON e1.id=o1.event_id
                WHERE o1.series_id='${seriesId}' AND o1.sequence=1) o_first
              WHERE o.series_id='${seriesId}'`),
            'Ada weekly study@0+30,Ada weekly study (later)@10140+45,Ada weekly study (later)@20220+45',
          );
          const changeReplay = await client.POST(
            '/api/v1/me/calendar/events/{eventId}/series-change',
            {
              params: { path: { eventId: secondOccurrence } },
              body: changeBody,
            },
          );
          assert.equal(changeReplay.response.status, 200);
          await signIn('permanent-school-learner');
          const inviteeCancel = await client.POST(
            '/api/v1/me/calendar/events/{eventId}/series-cancellation',
            { params: { path: { eventId: secondOccurrence } } },
          );
          assert.equal(inviteeCancel.response.status, 404);
          await signIn('permanent-learner', harbor);
          const cancelledFollowing = await client.POST(
            '/api/v1/me/calendar/events/{eventId}/series-cancellation',
            { params: { path: { eventId: secondOccurrence } } },
          );
          assert.equal(
            cancelledFollowing.response.status,
            200,
            JSON.stringify(cancelledFollowing.error),
          );
          assert.equal(cancelledFollowing.data?.cancelled, 2);
          assert.equal(
            read(`SELECT string_agg(e.state,',' ORDER BY o.sequence)
              FROM calendar_series_occurrences o
              JOIN calendar_events e ON e.id=o.event_id
              WHERE o.series_id='${seriesId}'`),
            'scheduled,cancelled,cancelled',
          );
          // The workspace calendar is one server range read, bounded to the
          // operations of the resolved workspace.
          const rangeQuery = {
            operationId: body.operationId,
            startsAt: new Date(Date.now() - 86400000).toISOString(),
            endsAt: new Date(Date.now() + 92 * 86400000).toISOString(),
          };
          const workspaceRange = await client.GET(
            '/api/v1/workspaces/calendar',
            {
              params: { query: rangeQuery },
            },
          );
          assert.equal(
            workspaceRange.response.status,
            200,
            JSON.stringify(workspaceRange.error),
          );
          const foreignRange = await client.GET('/api/v1/workspaces/calendar', {
            params: {
              query: {
                ...rangeQuery,
                operationId: '1000000c-0000-4000-8000-0000000011ff',
              },
            },
          });
          assert.ok(
            [403, 404].includes(foreignRange.response.status),
            String(foreignRange.response.status),
          );
          const overlongRange = await client.GET(
            '/api/v1/workspaces/calendar',
            {
              params: {
                query: {
                  ...rangeQuery,
                  endsAt: new Date(Date.now() + 200 * 86400000).toISOString(),
                },
              },
            },
          );
          assert.equal(overlongRange.response.status, 400);
        });

        // File operations require an explicitly scoped operation workspace.
        await signIn('permanent-admin', harbor);
        const catalogAssignment = await client.POST(
          '/api/v1/organizations/{organizationId}/role-assignments',
          {
            params: { path: { organizationId: harbor } },
            body: {
              assignmentId: '1000000b-0000-4000-8000-000000001006',
              personId: '10000000-0000-4000-8000-000000001006',
              roleCode: 'registrar',
              scopeKind: 'operation',
              scopeId: body.operationId,
            },
          },
        );
        assert.equal(
          catalogAssignment.response.status,
          201,
          JSON.stringify(catalogAssignment.error),
        );
        assert.equal(catalogAssignment.data?.state, 'active');
        const teacherId = '10000000-0000-4000-8000-000000001003';
        const placementPath = {
          organizationId: harbor,
          operationId: body.operationId,
        };
        const placement = {
          assignmentId: '1000000c-0000-4000-8000-000000001003',
          personId: teacherId,
          role: 'teacher' as const,
          validFrom: startsAt,
          validTo: endsAt,
        };
        const temporaryPlacement = {
          ...placement,
          assignmentId: '1000000d-0000-4000-8000-000000001003',
          role: 'tutor' as const,
        };
        const placeStaff =
          '/api/v1/organizations/{organizationId}/operations/{operationId}/staff-assignments';
        const endStaff =
          '/api/v1/organizations/{organizationId}/operations/{operationId}/staff-assignments/{assignmentId}/end';
        const assignmentBody = {
          title: 'Synthetic evidence exercise',
          instructions: 'Explain the evidence for a claim.',
          // Due in 22 hours, inside the one-day reminder window.
          dueAt: new Date(
            Math.floor((Date.now() + 22 * 3600000) / 60000) * 60000,
          ).toISOString(),
          idempotencyKey: 'ecosystem-teacher-assignment',
        };
        await signIn('permanent-teacher', harbor);
        const unplaced = await client.POST(
          '/api/v1/classes/{classId}/assignments',
          { params: { path: { classId } }, body: assignmentBody },
        );
        assert.equal(unplaced.response.status, 404);
        const selfPlacement = await client.POST(placeStaff, {
          params: { path: placementPath },
          body: placement,
        });
        assert.equal(selfPlacement.response.status, 403);
        await signIn('permanent-admin', harbor);
        const foreignPlacement = await client.POST(placeStaff, {
          params: {
            path: {
              organizationId: `${orgPrefix}14`,
              operationId: '10000000-0000-4000-8000-000000003002',
            },
          },
          headers,
          body: placement,
        });
        assert.ok([403, 404].includes(foreignPlacement.response.status));
        const ineligible = await client.POST(placeStaff, {
          params: { path: placementPath },
          headers,
          body: { ...placement, personId: learnerId },
        });
        assert.equal(ineligible.response.status, 404);
        const temporary = await client.POST(placeStaff, {
          params: { path: placementPath },
          headers,
          body: temporaryPlacement,
        });
        assert.equal(temporary.response.status, 200);
        const cutoff = new Date(Date.now() + 60_000).toISOString();
        const temporaryEnd = {
          params: {
            path: {
              ...placementPath,
              assignmentId: temporaryPlacement.assignmentId,
            },
          },
          headers,
          body: { validTo: cutoff },
        };
        const ended = await client.POST(endStaff, temporaryEnd);
        assert.equal(ended.response.status, 200);
        const endedReplay = await client.POST(endStaff, temporaryEnd);
        assert.deepEqual(endedReplay.data, ended.data);
        assert.equal(
          read(`SELECT count(*) FROM staff_assignments
            WHERE id='${temporaryPlacement.assignmentId}' AND valid_to='${cutoff}'::timestamptz`),
          '1',
        );
        const classStaffBody = {
          assignmentId: '1000000e-0000-4000-8000-000000001003',
          personId: teacherId,
          role: 'teacher' as const,
          validFrom: startsAt,
          validTo: endsAt,
        };
        await signIn('permanent-registrar', harbor);
        const uncovered = await client.POST(
          '/api/v1/classes/{classId}/staff-assignments',
          { params: { path: { classId } }, body: classStaffBody },
        );
        assert.equal(uncovered.response.status, 422);
        await signIn('permanent-admin', harbor);
        const operationalPlacement = await client.POST(placeStaff, {
          params: { path: placementPath },
          headers,
          body: placement,
        });
        assert.equal(
          operationalPlacement.response.status,
          200,
          JSON.stringify(operationalPlacement.error),
        );
        const placementReplay = await client.POST(placeStaff, {
          params: { path: placementPath },
          headers,
          body: placement,
        });
        assert.deepEqual(placementReplay.data, operationalPlacement.data);
        const changedPlacement = await client.POST(placeStaff, {
          params: { path: placementPath },
          headers,
          body: { ...placement, role: 'instructor' },
        });
        assert.equal(changedPlacement.response.status, 409);
        await signIn('permanent-registrar', harbor);
        const staff = await client.POST(
          '/api/v1/classes/{classId}/staff-assignments',
          { params: { path: { classId } }, body: classStaffBody },
        );
        assert.equal(staff.response.status, 200, JSON.stringify(staff.error));
        await signIn('permanent-admin', harbor);
        const coverageConflict = await client.POST(endStaff, {
          params: {
            path: { ...placementPath, assignmentId: placement.assignmentId },
          },
          headers,
          body: { validTo: cutoff },
        });
        assert.equal(coverageConflict.response.status, 422);
        assert.equal(
          read(`SELECT
            (SELECT count(*) FROM staff_assignments WHERE id='${placement.assignmentId}'
              AND operation_id='${body.operationId}' AND person_id='${teacherId}') || '|' ||
            (SELECT count(*) FROM class_staff_assignments WHERE id='${classStaffBody.assignmentId}'
              AND class_id='${classId}' AND person_id='${teacherId}') || '|' ||
            (SELECT count(*) FROM audit_events WHERE object_id='${placement.assignmentId}'
              AND action='staff_placement_created' AND actor_id='${admin}') || '|' ||
            (SELECT count(*) FROM audit_events WHERE object_id='${temporaryPlacement.assignmentId}'
              AND action='staff_placement_ended' AND actor_id='${admin}')`),
          '1|1|1|1',
        );
        // Teacher 360 and Student 360 read from the same person record.
        const teacherRecord = await client.GET(
          '/api/v1/organizations/{organizationId}/people/{personId}',
          {
            params: { path: { organizationId: harbor, personId: teacherId } },
            headers,
          },
        );
        assert.equal(
          teacherRecord.response.status,
          200,
          JSON.stringify(teacherRecord.error),
        );
        assert.deepEqual(
          teacherRecord.data?.classStaff.map((item) => [
            item.assignmentId,
            item.classId,
            item.role,
          ]),
          [[classStaffBody.assignmentId, classId, 'teacher']],
        );
        assert.ok(
          teacherRecord.data?.operationStaff.some(
            (item) => item.assignmentId === placement.assignmentId,
          ),
        );
        assert.ok(
          teacherRecord.data?.activity.some(
            (event) =>
              event.kind === 'class_staffed' &&
              event.recordId === classStaffBody.assignmentId,
          ),
        );
        const learnerRecord = await client.GET(
          '/api/v1/organizations/{organizationId}/people/{personId}',
          {
            params: { path: { organizationId: harbor, personId: learnerId } },
            headers,
          },
        );
        assert.equal(
          learnerRecord.response.status,
          200,
          JSON.stringify(learnerRecord.error),
        );
        assert.deepEqual(
          learnerRecord.data?.classEnrollments
            .filter((item) => item.classEnrollmentId === enrollmentId)
            .map((item) => [item.classId, item.state, item.creditMode]),
          [[classId, 'active', 'noncredit']],
        );
        assert.ok(
          learnerRecord.data?.programEnrollments.some(
            (item) => item.deploymentId === deploymentId,
          ),
        );
        await signIn('permanent-teacher', harbor);
        const authored = await client.POST(
          '/api/v1/classes/{classId}/assignments',
          { params: { path: { classId } }, body: assignmentBody },
        );
        assert.equal(
          authored.response.status,
          201,
          JSON.stringify(authored.error),
        );
        const assignmentId = text(authored.data, 'assignmentId');
        const publishedAssignment = await client.POST(
          '/api/v1/assignments/{assignmentId}/publish',
          {
            params: { path: { assignmentId } },
            body: {
              revisionId: text(authored.data, 'revisionId'),
              maxPoints: '10',
              recipientEnrollmentIds: [enrollmentId],
              idempotencyKey: 'ecosystem-teacher-publish',
            },
          },
        );
        assert.equal(publishedAssignment.response.status, 200);
        assert.equal(publishedAssignment.data?.recipientCount, 1);
        await signIn('permanent-learner', harbor);
        // The due date is on the learner's calendar and reminded a day ahead.
        const dueCalendar = await client.GET('/api/v1/me/calendar', {
          params: {
            query: {
              startsAt: new Date().toISOString(),
              endsAt: new Date(Date.now() + 2 * 86400000).toISOString(),
              limit: 99,
            },
          },
        });
        assert.equal(dueCalendar.response.status, 200);
        const dueEntry = dueCalendar.data?.items.find(
          (item) => item.id === assignmentId,
        );
        assert.equal(dueEntry?.source, 'due');
        assert.equal(dueEntry?.sourceId, classId);
        assert.equal(dueEntry?.startsAt, assignmentBody.dueAt);
        read('SELECT becomuna_auth.issue_assignment_due_reminders(100)');
        read('SELECT becomuna_auth.issue_assignment_due_reminders(100)');
        assert.equal(
          read(`SELECT count(*) FROM notifications
            WHERE person_id='${learnerId}' AND kind='reminder'
              AND payload->>'source'='assignment_due'
              AND payload->>'assignmentId'='${assignmentId}'`),
          '1',
        );
        // Family view: a guardian with gradebook authority sees the due date
        // with the learner's name, until the learner is an adult.
        const familyDue = (adult: boolean) =>
          read(`BEGIN;
            INSERT INTO guardian_authorities(id,guardian_id,dependent_id,scope,verified_by,valid_from)
            VALUES ('1000000c-0000-4000-8000-000000001130',
              '10000000-0000-4000-8000-000000001005','${learnerId}',
              '{"attendance":true,"gradebook":true}','10000000-0000-4000-8000-000000001006',now()-interval '1 day');
            ${
              adult
                ? `INSERT INTO person_operation_profiles(id,person_id,operation_id,display_name,birth_date)
              SELECT '1000000c-0000-4000-8000-000000001131',ce.person_id,ce.operation_id,'Adult learner',
                current_date-interval '30 years'
              FROM class_enrollments ce WHERE ce.person_id='${learnerId}' AND ce.class_id='${classId}'
              ON CONFLICT (person_id,operation_id) DO UPDATE SET birth_date=EXCLUDED.birth_date;`
                : ''
            }
            SELECT set_config('becomuna.actor_person_id','10000000-0000-4000-8000-000000001005',true);
            SELECT count(*) FROM becomuna_auth.my_calendar_range(now(),now()+interval '2 days',100,NULL)
              WHERE source_kind='family' AND source_id='${classId}' AND title LIKE '%due';
            ROLLBACK;`)
            .split('\n')
            .filter(Boolean)
            .at(-2);
        assert.equal(familyDue(false), '1');
        assert.equal(familyDue(true), '0');
        const submittedAssignment = await client.POST(
          '/api/v1/assignments/{assignmentId}/submissions',
          {
            params: { path: { assignmentId } },
            body: {
              response: { answer: 'Evidence supports the claim.' },
              idempotencyKey: 'ecosystem-teacher-submission',
            },
          },
        );
        assert.equal(submittedAssignment.response.status, 201);
        const submissionId = text(submittedAssignment.data, 'submissionId');
        // A staff placement is not an individual-record access grant.
        await signIn('permanent-teacher', harbor);
        const deniedGrade = await client.POST(
          '/api/v1/submissions/{submissionId}/grades',
          {
            params: { path: { submissionId } },
            body: {
              points: '9',
              feedback: 'Clear explanation.',
              expectedHead: 0,
              idempotencyKey: 'ecosystem-grade-without-access',
            },
          },
        );
        assert.equal(deniedGrade.response.status, 404);
        assert.equal(
          read(`SELECT
            (SELECT count(*) FROM submissions WHERE id='${submissionId}' AND state='submitted') || '|' ||
            (SELECT count(*) FROM evaluation_revisions v JOIN evaluations e ON e.id=v.evaluation_id
              WHERE e.class_enrollment_id='${enrollmentId}')`),
          '1|0',
        );
        // Institutional duty is attested by the manager against a separately
        // uploaded, activated and immutable operation-owned policy document.
        await signIn('permanent-registrar', harbor);
        const policyBytes = Buffer.from(
          'Synthetic institution policy: assigned teachers may review and grade the learner evidence for their assigned workshop under manager-authorized, time-limited access.',
        );
        fixtureUploadBytes = policyBytes;
        const policyUpload = await client.POST('/api/v1/files/uploads', {
          body: {
            operationId: body.operationId,
            contentType: 'application/pdf',
            size: policyBytes.length,
            sha256: createHash('sha256').update(policyBytes).digest('hex'),
            idempotencyKey: 'ecosystem-gradebook-policy-upload',
          },
        });
        assert.equal(policyUpload.response.status, 200);
        const policyUploadId = text(policyUpload.data, 'uploadId');
        const policyUploadParams = {
          path: { operationId: body.operationId, uploadId: policyUploadId },
        };
        const policyVerified = await client.POST(
          '/api/v1/operations/{operationId}/files/uploads/{uploadId}/complete',
          { params: policyUploadParams },
        );
        assert.equal(policyVerified.response.status, 200);
        const policyActivated = await client.POST(
          '/api/v1/operations/{operationId}/files/uploads/{uploadId}/activate',
          { params: policyUploadParams },
        );
        assert.equal(policyActivated.response.status, 200);
        fixtureUploadBytes = curriculumBytes;
        const policyDocument = await client.POST(
          '/api/v1/operations/{operationId}/files/documents/versions',
          {
            params: { path: { operationId: body.operationId } },
            body: {
              uploadId: policyUploadId,
              title: 'Synthetic institutional gradebook authority policy',
              expectedRevision: 0,
              idempotencyKey: 'ecosystem-gradebook-policy-version',
            },
          },
        );
        assert.equal(
          policyDocument.response.status,
          200,
          JSON.stringify(policyDocument.error),
        );
        const evidenceVersionId = text(policyDocument.data, 'versionId');
        const grantPath =
          '/api/v1/organizations/{organizationId}/operations/{operationId}/learner-gradebook-grants';
        const revokePath =
          '/api/v1/organizations/{organizationId}/operations/{operationId}/learner-gradebook-grants/{grantId}/revocation';
        const grantBody = {
          classEnrollmentId: enrollmentId,
          granteeId: teacherId,
          roleAssignmentId: '10000006-0000-4000-8000-000000001003',
          permission: 'write_gradebook' as const,
          evidenceVersionId,
          validTo: new Date(Date.now() + 86400000).toISOString(),
          attestation:
            'The institution authorizes this assigned teacher to grade this learner under the attached verified policy.',
          idempotencyKey: 'ecosystem-teacher-gradebook-grant',
        };
        await signIn('permanent-teacher', harbor);
        const unauthorizedGrant = await client.POST(grantPath, {
          params: { path: placementPath },
          body: grantBody,
        });
        assert.equal(unauthorizedGrant.response.status, 403);
        await signIn('permanent-admin', harbor);
        const missingEvidence = await client.POST(grantPath, {
          params: { path: placementPath },
          headers,
          body: {
            ...grantBody,
            evidenceVersionId: '1000000f-0000-4000-8000-000000001003',
          },
        });
        assert.equal(
          missingEvidence.response.status,
          404,
          JSON.stringify(missingEvidence.error),
        );
        const wrongRole = await client.POST(grantPath, {
          params: { path: placementPath },
          headers,
          body: {
            ...grantBody,
            roleAssignmentId: '10000006-0000-4000-8000-000000001001',
          },
        });
        assert.ok([403, 404].includes(wrongRole.response.status));
        const foreignGrant = await client.POST(grantPath, {
          params: {
            path: {
              organizationId: `${orgPrefix}14`,
              operationId: '10000000-0000-4000-8000-000000003002',
            },
          },
          headers,
          body: grantBody,
        });
        assert.ok([403, 404].includes(foreignGrant.response.status));
        const expiredGrant = await client.POST(grantPath, {
          params: { path: placementPath },
          headers,
          body: { ...grantBody, validTo: startsAt },
        });
        assert.equal(expiredGrant.response.status, 422);
        const granted = await client.POST(grantPath, {
          params: { path: placementPath },
          headers,
          body: grantBody,
        });
        assert.equal(
          granted.response.status,
          200,
          JSON.stringify(granted.error),
        );
        const grantId = text(granted.data, 'grantId');
        const replayedGrant = await client.POST(grantPath, {
          params: { path: placementPath },
          headers,
          body: grantBody,
        });
        assert.deepEqual(replayedGrant.data, granted.data);
        const changedGrant = await client.POST(grantPath, {
          params: { path: placementPath },
          headers,
          body: {
            ...grantBody,
            attestation:
              'Changed institutional attestation must not be accepted.',
          },
        });
        assert.equal(changedGrant.response.status, 409);
        await signIn('permanent-teacher', harbor);
        const gradeParams = { path: { submissionId } };
        const grade = await client.POST(
          '/api/v1/submissions/{submissionId}/grades',
          {
            params: gradeParams,
            body: {
              points: '8',
              feedback: 'Evidence reviewed.',
              expectedHead: 0,
              idempotencyKey: 'ecosystem-grade-first',
            },
          },
        );
        assert.equal(grade.response.status, 200, JSON.stringify(grade.error));
        const staleGrade = await client.POST(
          '/api/v1/submissions/{submissionId}/grades',
          {
            params: gradeParams,
            body: {
              points: '9',
              feedback: 'Stale revision.',
              expectedHead: 0,
              idempotencyKey: 'ecosystem-grade-stale',
            },
          },
        );
        assert.equal(staleGrade.response.status, 409);
        const correctedGrade = await client.POST(
          '/api/v1/submissions/{submissionId}/grades',
          {
            params: gradeParams,
            body: {
              points: '9',
              feedback: 'Clear supporting evidence.',
              reason: 'Review of the supporting explanation.',
              expectedHead: 1,
              idempotencyKey: 'ecosystem-grade-corrected',
            },
          },
        );
        assert.equal(
          correctedGrade.response.status,
          200,
          JSON.stringify(correctedGrade.error),
        );
        const gradeRevisionId = text(correctedGrade.data, 'revisionId');
        await signIn('permanent-learner', harbor);
        const hiddenGrade = await client.GET(
          '/api/v1/classes/{classId}/gradebook',
          {
            params: { path: { classId } },
          },
        );
        assert.equal(hiddenGrade.response.status, 200);
        assert.equal(hiddenGrade.data?.items.length, 0);
        await signIn('permanent-teacher', harbor);
        const releasedGrade = await client.POST(
          '/api/v1/grade-revisions/{revisionId}/release',
          {
            params: { path: { revisionId: gradeRevisionId } },
          },
        );
        assert.equal(releasedGrade.response.status, 200);
        await signIn('permanent-learner', harbor);
        const visibleGrade = await client.GET(
          '/api/v1/classes/{classId}/gradebook',
          {
            params: { path: { classId } },
          },
        );
        assert.equal(visibleGrade.response.status, 200);
        assert.equal(visibleGrade.data?.items.length, 1);
        assert.equal(visibleGrade.data?.items[0]?.points, '9.000000');
        await signIn('permanent-admin', harbor);
        const revocation = {
          params: { path: { ...placementPath, grantId } },
          headers,
          body: { reason: 'Synthetic grading duty concluded.' },
        };
        const revokedGrant = await client.POST(revokePath, revocation);
        assert.equal(revokedGrant.response.status, 200);
        const revokedReplay = await client.POST(revokePath, revocation);
        assert.deepEqual(revokedReplay.data, revokedGrant.data);
        await signIn('permanent-teacher', harbor);
        const deniedAfterRevocation = await client.POST(
          '/api/v1/submissions/{submissionId}/grades',
          {
            params: gradeParams,
            body: {
              points: '10',
              feedback: 'Must not be recorded.',
              reason: 'Unauthorized correction.',
              expectedHead: 2,
              idempotencyKey: 'ecosystem-grade-revoked',
            },
          },
        );
        assert.ok([403, 404].includes(deniedAfterRevocation.response.status));
        assert.equal(
          read(`SELECT
            (SELECT count(*) FROM individual_access_grants g JOIN entity_refs er ON er.id=g.scope_id
              WHERE g.id='${grantId}' AND g.subject_id='${learnerId}' AND g.grantee_id='${teacherId}'
                AND er.class_id='${classId}' AND g.evidence_id='${evidenceVersionId}'
                AND g.purpose='instructional_gradebook' AND g.revoked_at IS NOT NULL) || '|' ||
            (SELECT count(*) FROM audit_events WHERE object_id='${grantId}'
              AND action IN ('learner_gradebook_granted','learner_gradebook_revoked')) || '|' ||
            (SELECT count(*) FROM evaluation_revisions v JOIN evaluations e ON e.id=v.evaluation_id
              WHERE e.class_enrollment_id='${enrollmentId}') || '|' ||
            (SELECT count(*) FROM evaluation_revisions WHERE id='${gradeRevisionId}'
              AND points=9 AND released_at IS NOT NULL)`),
          '1|2|2|1',
        );
        // Use the same enrolled learner for curriculum and completion.
        await signIn('permanent-registrar', harbor);
        const upload = await client.POST('/api/v1/files/uploads', {
          body: {
            operationId: body.operationId,
            contentType: 'application/pdf',
            size: curriculumBytes.length,
            sha256: curriculumDigest,
            idempotencyKey: 'ecosystem-intro-upload',
          },
        });
        assert.equal(upload.response.status, 200, JSON.stringify(upload.error));
        const uploadId = text(upload.data, 'uploadId');
        const uploadParams = {
          path: { operationId: body.operationId, uploadId },
        };
        const uploaded = await client.POST(
          '/api/v1/operations/{operationId}/files/uploads/{uploadId}/complete',
          { params: uploadParams },
        );
        assert.equal(uploaded.response.status, 200);
        const activated = await client.POST(
          '/api/v1/operations/{operationId}/files/uploads/{uploadId}/activate',
          { params: uploadParams },
        );
        assert.equal(activated.response.status, 200);
        const assetId = text(activated.data, 'assetId');
        const rights = await client.POST('/api/v1/curriculum/rights', {
          body: {
            operationId: body.operationId,
            assetId,
            idempotencyKey: 'ecosystem-intro-rights',
          },
        });
        assert.equal(rights.response.status, 200);
        const nativeClass = await client.POST('/api/v1/classes', {
          body: {
            deploymentId,
            title: 'Synthetic native self-paced workshop',
            deliveryMode: 'self_paced',
            sessionCount: 0,
            idempotencyKey: 'ecosystem-native-class',
          },
        });
        assert.equal(nativeClass.response.status, 200);
        const nativeClassId = text(nativeClass.data, 'classId');
        const nativeRegistration = await client.POST(
          '/api/v1/classes/{classId}/registration',
          {
            params: { path: { classId: nativeClassId } },
            body: {
              open: true,
              audience: 'open',
              idempotencyKey: 'ecosystem-native-registration',
            },
          },
        );
        assert.equal(nativeRegistration.response.status, 200);
        await signIn('permanent-learner', harbor);
        const nativeEnrollment = await client.POST(
          '/api/v1/class-enrollments',
          {
            body: {
              ...enrollmentBody,
              classId: nativeClassId,
              idempotencyKey: 'ecosystem-native-enroll',
            },
          },
        );
        assert.equal(nativeEnrollment.response.status, 200);
        const nativeEnrollmentId = text(
          nativeEnrollment.data,
          'classEnrollmentId',
        );
        for (const [variant, learningClassId, learningEnrollmentId] of [
          ['intro', classId, enrollmentId],
          ['native', nativeClassId, nativeEnrollmentId],
        ] as const) {
          await signIn('permanent-registrar', harbor);
          const key = (suffix: string) => `ecosystem-${variant}-${suffix}`;
          const draft = await client.POST('/api/v1/curriculum/drafts', {
            body: {
              operationId: body.operationId,
              title: `Synthetic ${variant} practice`,
              code: variant === 'intro' ? 'SYNTH-DIGITAL' : 'SYNTH-NATIVE',
              revision: 1,
              units: [
                {
                  title: 'Digital skills',
                  lessons: [
                    {
                      title: 'Evidence and claims',
                      activities: [
                        {
                          title: 'Evidence practice',
                          kind: 'reading',
                          ...(variant === 'intro' ? { assetId } : {}),
                        },
                      ],
                    },
                  ],
                },
              ],
              idempotencyKey: key('curriculum'),
            },
          });
          assert.equal(draft.response.status, 200);
          const courseVersionId = text(draft.data, 'courseVersionId');
          const review = await client.POST('/api/v1/curriculum/reviews', {
            body: {
              operationId: body.operationId,
              courseVersionId,
              decision: 'approved',
              idempotencyKey: key('review'),
            },
          });
          assert.equal(review.response.status, 200);
          const publishedCourse = await client.POST(
            '/api/v1/curriculum/publications',
            {
              body: {
                operationId: body.operationId,
                courseVersionId,
                idempotencyKey: key('curriculum-publish'),
              },
            },
          );
          assert.equal(publishedCourse.response.status, 200);
          const manifestId = text(publishedCourse.data, 'manifestId');
          assert.equal(
            read(`SELECT count(*) FROM content_manifest_items
              WHERE manifest_id='${manifestId}'`),
            variant === 'intro' ? '1' : '0',
          );
          const adopted = await client.POST(
            '/api/v1/classes/{classId}/curriculum-adoptions',
            {
              params: { path: { classId: learningClassId } },
              body: {
                courseVersionId,
                idempotencyKey: key('adopt'),
              },
            },
          );
          assert.equal(adopted.response.status, 200);
          const policy = await client.POST('/api/v1/completion-policies', {
            body: {
              ownerId: harbor,
              code: `synthetic-${variant}-completion`,
              revision: 1,
              requiresCourseCompletion: true,
              requiresVerifiedTime: false,
              idempotencyKey: key('policy'),
            },
          });
          assert.equal(policy.response.status, 200);
          const policyId = text(policy.data, 'policyId');
          const policyAdoption = await client.POST(
            '/api/v1/classes/{classId}/completion-policy-adoptions',
            {
              params: { path: { classId: learningClassId } },
              body: {
                policyId,
                idempotencyKey: key('policy-adoption'),
              },
            },
          );
          assert.equal(policyAdoption.response.status, 200);
          const completionPath = {
            path: { classEnrollmentId: learningEnrollmentId },
          };
          const completionBody = {
            policyId,
            idempotencyKey: key('outcome'),
          };
          const premature = await client.POST(
            '/api/v1/class-enrollments/{classEnrollmentId}/completion',
            { params: completionPath, body: completionBody },
          );
          assert.equal(premature.response.status, 422);

          await signIn('permanent-learner', harbor);
          const activities = await client.GET(
            '/api/v1/classes/{classId}/curriculum/activities',
            { params: { path: { classId: learningClassId } } },
          );
          assert.equal(activities.response.status, 200);
          assert.equal(activities.data?.items.length, 1);
          const activityId = text(activities.data?.items[0], 'activityId');
          const study = await client.POST(
            '/api/v1/class-enrollments/{enrollmentId}/study-sessions',
            {
              params: { path: { enrollmentId: learningEnrollmentId } },
              body: {
                clientId: '10000009-0000-4000-8000-000000000001',
                idempotencyKey: key('study'),
              },
            },
          );
          assert.equal(study.response.status, 201);
          const studyId = text(study.data, 'studyId');
          // Allow the millisecond-resolution client clock to advance past the
          // database's microsecond-resolution study start, as in WS-04.
          await new Promise((resolve) => setTimeout(resolve, 20));
          const event = await client.POST(
            '/api/v1/study-sessions/{studyId}/activities',
            {
              params: { path: { studyId } },
              body: {
                activityId,
                eventKey: key('study-event'),
                kind: 'completed',
                occurredAt: new Date().toISOString(),
                payload: { source: 'synthetic-learner' },
              },
            },
          );
          assert.equal(event.response.status, 201, JSON.stringify(event.error));
          const completedActivity = await client.POST(
            '/api/v1/study-sessions/{studyId}/activities/{activityId}/completion',
            {
              params: { path: { studyId, activityId } },
              body: { idempotencyKey: key('activity-complete') },
            },
          );
          assert.equal(completedActivity.response.status, 201);
          const end = await client.POST(
            '/api/v1/study-sessions/{studyId}/end',
            {
              params: { path: { studyId } },
            },
          );
          assert.equal(end.response.status, 200);
          const progress = await client.GET(
            '/api/v1/classes/{classId}/learning-progress',
            { params: { path: { classId: learningClassId } } },
          );
          assert.equal(progress.response.status, 200);
          assert.equal(progress.data?.completedActivityCount, 1);

          await signIn('permanent-registrar', harbor);
          const outcome = await client.POST(
            '/api/v1/class-enrollments/{classEnrollmentId}/completion',
            { params: completionPath, body: completionBody },
          );
          assert.equal(outcome.response.status, 200);
          const outcomeId = text(outcome.data, 'outcomeId');
          const evidenceId = text(completedActivity.data, 'completionId');
          const lineage = read(`SELECT count(*) FROM class_outcome_evidence
            WHERE outcome_id='${outcomeId}'
              AND activity_completion_id='${evidenceId}'`);
          assert.equal(lineage, '1');
          const finalState = read(`SELECT credit_mode || ':' || state
            FROM class_enrollments WHERE id='${learningEnrollmentId}'`);
          assert.equal(finalState, 'noncredit:completed');
        }
        const active = read(`SELECT count(*) FROM role_assignments
          WHERE id::text LIKE '10000007-%'
            AND valid_from<=now() AND revoked_at IS NULL`);
        assert.equal(active, '8');
        const identities = read(`SELECT count(*) FROM auth_identities
          WHERE id::text LIKE '10000008-%'`);
        assert.equal(identities, '9');
        const outsider = read(`SELECT status FROM accounts
          WHERE id='10000003-0000-4000-8000-000000001010'`);
        assert.equal(outsider, 'pending');
      });

      await test('SHCU-01 blank institution establishment and scoped readback', async () => {
        const organizationId = randomUUID();
        const operationId = randomUUID();
        const siteId = randomUUID();
        const sitePath = { organizationId, siteId };
        const headers = { 'X-Becomuna-Organization': organizationId };
        await signIn('staff-a', IDS.harbor);
        const body = {
          id: organizationId,
          name: 'Synthetic SHCU',
          legalName: 'Synthetic SHCU',
        };
        const created = await client.POST('/api/v1/organizations', {
          body,
          headers: { 'Idempotency-Key': organizationId },
        });
        assert.equal(
          created.response.status,
          201,
          JSON.stringify(created.error),
        );
        const replay = await client.POST('/api/v1/organizations', {
          body,
          headers: { 'Idempotency-Key': organizationId },
        });
        assert.equal(replay.response.status, 201);
        assert.equal(
          text(replay.data, 'entityRefId'),
          text(created.data, 'entityRefId'),
        );
        const operation = await client.POST(
          '/api/v1/organizations/{organizationId}/operations',
          {
            params: { path: { organizationId } },
            body: {
              id: operationId,
              name: 'Community education',
              kind: 'community_learning',
            },
          },
        );
        assert.equal(
          operation.response.status,
          201,
          JSON.stringify(operation.error),
        );
        const site = await client.POST(
          '/api/v1/organizations/{organizationId}/sites',
          {
            params: { path: { organizationId } },
            body: {
              id: siteId,
              operationId,
              name: 'Synthetic SHCU Learning Center',
              kind: 'physical',
              timezone: 'America/Los_Angeles',
            },
          },
        );
        assert.equal(site.response.status, 201, JSON.stringify(site.error));
        await signIn('staff-a', organizationId);
        const readSite = await client.GET(
          '/api/v1/organizations/{organizationId}/sites/{siteId}',
          { params: { path: sitePath }, headers },
        );
        assert.equal(readSite.response.status, 200);
        assert.equal(text(readSite.data, 'operationId'), operationId);
        assert.equal(text(readSite.data, 'timezone'), 'America/Los_Angeles');
        await signIn('outsider', IDS.fields);
        const denied = await client.GET(
          '/api/v1/organizations/{organizationId}/sites/{siteId}',
          { params: { path: sitePath }, headers },
        );
        assert.equal(denied.response.status, 404);
        await signIn('staff-a', organizationId);
        const persisted = await client.GET(
          '/api/v1/organizations/{organizationId}/sites/{siteId}',
          { params: { path: sitePath }, headers },
        );
        assert.equal(persisted.response.status, 200);
        assert.deepEqual(persisted.data, readSite.data);

        // Use the site just established through the SDK. This journey owns
        // its records and must not depend on a seeded directory or profile.
        const profileRoute =
          '/api/v1/organizations/{organizationId}/sites/{siteId}/profile' as const;
        const readProfile = () =>
          client.GET(profileRoute, { headers, params: { path: sitePath } });
        const initial = await readProfile();
        assert.equal(initial.response.status, 200);
        assert.ok(initial.data);
        assert.equal(initial.data.profileRevision, null);
        const change = {
          id: randomUUID(),
          expected: {
            siteId,
            organizationId,
            profileRevision: initial.data.profileRevision,
            name: initial.data.name,
            timezone: initial.data.timezone,
            status: initial.data.status,
          },
          name: initial.data.name + ' Downtown',
          timezone: 'America/Chicago',
        };
        const saveProfile = () =>
          client.POST(profileRoute, {
            headers,
            params: { path: sitePath },
            body: change,
          });
        const saved = await saveProfile();
        assert.equal(saved.response.status, 200, JSON.stringify(saved.error));
        assert.equal(saved.data?.profileRevision, change.id);
        assert.deepEqual((await saveProfile()).data, saved.data);
        const spaceRoute =
          '/api/v1/organizations/{organizationId}/spaces' as const;
        const listSpaces = () =>
          client.GET(spaceRoute, {
            headers,
            params: { path: { organizationId } },
          });
        assert.deepEqual((await listSpaces()).data, {
          items: [],
          nextCursor: null,
        });
        const space = await client.POST(spaceRoute, {
          headers,
          params: { path: { organizationId } },
          body: {
            id: randomUUID(),
            siteId,
            name: 'Virtual meeting room',
            kind: 'virtual',
            capacity: 0,
          },
        });
        assert.equal(space.response.status, 201, JSON.stringify(space.error));
        await signIn('outsider', IDS.fields);
        assert.equal((await readProfile()).response.status, 404);
        assert.equal((await saveProfile()).response.status, 404);
        assert.equal((await listSpaces()).response.status, 404);
        await signIn('staff-a', organizationId);
        assert.deepEqual((await readProfile()).data, saved.data);
        const ordinarySite = await client.GET(
          '/api/v1/organizations/{organizationId}/sites/{siteId}',
          { headers, params: { path: sitePath } },
        );
        assert.equal(ordinarySite.data?.name, change.name);
        assert.equal(ordinarySite.data?.timezone, change.timezone);
        const facilities = await listSpaces();
        assert.deepEqual(facilities.data?.items, [space.data]);
        assert.equal(facilities.data?.items[0]?.capacity, 0);

        // Provision real scoped grants in the institution created above.
        const staff = [
          { roleCode: 'teacher', givenName: 'SHCU teacher' },
          { roleCode: 'registrar', givenName: 'SHCU registrar' },
        ] as const;
        const invited = [];
        for (const member of staff) {
          const assignmentId = randomUUID();
          const personId = randomUUID();
          const email = `shcu-${personId}@example.test`;
          const accessCode = `Start-${randomUUID()}!`;
          const invitation = await client.POST(
            '/api/v1/organizations/{organizationId}/invitations',
            {
              params: { path: { organizationId } },
              headers,
              body: {
                assignmentId,
                personId,
                accountId: randomUUID(),
                grantId: randomUUID(),
                contactId: randomUUID(),
                givenName: member.givenName,
                familyName: 'Synthetic',
                email,
                roleCode: member.roleCode,
                scopeKind: 'operation',
                scopeId: operationId,
              },
            },
          );
          assert.equal(invitation.response.status, 201);
          assert.equal(text(invitation.data, 'state'), 'pending');
          const invitationCode = invitation.data?.invitationCode;
          assert.ok(invitationCode);
          credentials.replace('');
          const registration = await client.POST('/api/v1/auth/registrations', {
            body: { email, accessCode, invitationCode },
          });
          assert.equal(registration.response.status, 201);
          assert.equal(registration.data?.personId, personId);
          credentials.replace(registration.data?.credential ?? '');
          const pending = await client.GET('/api/v1/me/role-invitations');
          assert.equal(pending.response.status, 200);
          const discovered = pending.data?.items.find(
            (item) =>
              item.organizationId === organizationId &&
              item.scopeId === operationId &&
              item.roleCode === member.roleCode,
          );
          assert.ok(discovered);
          assert.equal(discovered.assignmentId, assignmentId);
          const accepted = await client.POST(
            '/api/v1/role-assignments/{assignmentId}/acceptance',
            { params: { path: { assignmentId: discovered.assignmentId } } },
          );
          assert.equal(accepted.response.status, 200);
          assert.equal(text(accepted.data, 'state'), 'active');
          const session = await client.GET('/api/v1/auth/sessions/current', {
            headers,
          });
          assert.equal(session.response.status, 200);
          assert.equal(
            text(session.data?.workspace, 'organizationId'),
            organizationId,
          );
          const remaining = await client.GET('/api/v1/me/role-invitations');
          assert.deepEqual(remaining.data?.items, []);
          await client.DELETE('/api/v1/auth/sessions/current');
          credentials.replace('');
          invited.push({ ...member, personId, email, accessCode });
          await signIn('staff-a', organizationId);
        }
        const directory = await client.GET(
          '/api/v1/organizations/{organizationId}/people',
          { params: { path: { organizationId } }, headers },
        );
        assert.equal(directory.response.status, 200);
        for (const member of invited) {
          assert.ok(
            directory.data?.items.some(
              (row) => text(row, 'personId') === member.personId,
            ),
          );
        }
        const loginMember = async ({
          email,
          accessCode,
          personId,
        }: {
          email: string;
          accessCode: string;
          personId: string;
        }) => {
          credentials.replace('');
          const login = await client.POST('/api/v1/auth/sessions', {
            body: { email, accessCode },
            headers,
          });
          assert.equal(login.response.status, 201);
          assert.equal(login.data?.personId, personId);
          credentials.replace(login.data?.credential ?? '');
        };
        const teacher = invited.find((member) => member.roleCode === 'teacher');
        assert.ok(teacher);
        await loginMember(teacher);
        const deniedDirectory = await client.GET(
          '/api/v1/organizations/{organizationId}/people',
          { params: { path: { organizationId } }, headers },
        );
        assert.equal(deniedDirectory.response.status, 404);

        const registrar = invited.find(
          (member) => member.roleCode === 'registrar',
        );
        assert.ok(registrar);
        await loginMember(registrar);
        const offering = {
          operationId,
          programTitle: 'Synthetic SHCU digital skills',
          offeringTitle: 'Four-session digital confidence workshop',
          description: 'Noncredit community learning acceptance scenario.',
          revision: 1,
          creditEligible: false,
          idempotencyKey: `shcu-publication-${organizationId}`,
        };
        const published = await client.POST('/api/v1/offerings/publications', {
          body: offering,
        });
        assert.equal(published.response.status, 200);
        assert.equal(published.data?.versionState, 'published');
        assert.equal(published.data?.creditEligible, false);
        const repeated = await client.POST('/api/v1/offerings/publications', {
          body: offering,
        });
        assert.equal(repeated.response.status, 200);
        assert.deepEqual(repeated.data, published.data);
        await signIn('outsider', IDS.fields);
        const crossTenant = await client.POST(
          '/api/v1/offerings/publications',
          {
            body: { ...offering, idempotencyKey: randomUUID() },
          },
        );
        assert.equal(crossTenant.response.status, 404);
      });

      // Exhaust the shared login budget only after all successful sign-ins.
      await test('APP00 repeated invalid native logins are throttled', async () => {
        credentials.replace('');
        let rateLimited = false;
        for (let attempt = 0; attempt < 6; attempt += 1) {
          const rejected = await client.POST('/api/v1/auth/sessions', {
            body: {
              email: 'rate-limit@example.invalid',
              accessCode: 'deliberately-wrong-code',
            },
          });
          assert.ok([401, 429].includes(rejected.response.status));
          rateLimited ||= rejected.response.status === 429;
        }
        assert.equal(rateLimited, true);
      });
    } finally {
      await app.close();
      await new Promise<void>((resolve, reject) => {
        jwks.close((error) => (error ? reject(error) : resolve()));
      });
    }
  },
);
