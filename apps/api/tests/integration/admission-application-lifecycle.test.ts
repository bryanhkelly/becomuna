import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { exportJWK, generateKeyPair, SignJWT, type JWK } from 'jose';
import {
  createBecomunaClient,
  credentialStore,
} from '../../../../packages/sdk/src/index.js';
import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config.js';

const DATABASE = 'becomuna_test_pap_lifecycle';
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

const HARBOR_OPERATION = 'f1000000-0000-4000-8000-000000000006';
const HARBOR_DEPLOYMENT = 'f1000000-0000-4000-8000-000000000010';
const OUTSIDER_PERSON = 'f1000000-0000-4000-8000-000000000027';
const HARBOR_ORG = 'f1000000-0000-4000-8000-000000000001';

function assertDisposable(name: string): void {
  if (process.env['BECOMUNA_DISPOSABLE'] !== '1') {
    throw new Error('BECOMUNA_DISPOSABLE=1 is required.');
  }
  if (!name.startsWith('becomuna_test_')) {
    throw new Error(`Refusing database ${name}.`);
  }
}

function psql(database: string, sql: string): string {
  if (database !== 'postgres') {
    assertDisposable(database);
  }
  const prefix = ['-v', 'ON_ERROR_STOP=1', '-X', '-At', '-c', sql];
  if (adminUrl) {
    const url = new URL(adminUrl);
    url.pathname = `/${database}`;
    return execFileSync('psql', ['-d', url.toString(), ...prefix], {
      encoding: 'utf8',
    }).replaceAll('\r\n', '\n');
  }
  return execFileSync(
    'sudo',
    ['-u', 'postgres', 'psql', '-d', database, ...prefix],
    { encoding: 'utf8' },
  ).replaceAll('\r\n', '\n');
}

function resetDatabase(): void {
  assertDisposable(DATABASE);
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
    stdio: 'inherit',
  });
  if (suppliedRuntimeUrl) {
    psql(
      DATABASE,
      `GRANT CONNECT ON DATABASE ${DATABASE} TO becomuna_api_runtime`,
    );
  } else {
    psql(
      DATABASE,
      `DO $$ BEGIN
         CREATE ROLE becomuna_api_runtime LOGIN PASSWORD '${PASSWORD}'
           NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT;
       EXCEPTION WHEN duplicate_object THEN
         ALTER ROLE becomuna_api_runtime PASSWORD '${PASSWORD}';
       END $$;
       GRANT becomuna_app TO becomuna_api_runtime;
       GRANT CONNECT ON DATABASE ${DATABASE} TO becomuna_api_runtime;`,
    );
  }
  const seed = fileURLToPath(
    new URL(
      '../../../../packages/database/schema/fixtures/api_foundation_seed.sql',
      import.meta.url,
    ),
  );
  execFileSync(
    adminUrl ? 'psql' : 'sudo',
    adminUrl
      ? [
          '-v',
          'ON_ERROR_STOP=1',
          '-d',
          (() => {
            const url = new URL(adminUrl);
            url.pathname = `/${DATABASE}`;
            return url.toString();
          })(),
          '-f',
          seed,
        ]
      : [
          '-u',
          'postgres',
          'psql',
          '-v',
          'ON_ERROR_STOP=1',
          '-d',
          DATABASE,
          '-f',
          seed,
        ],
    { encoding: 'utf8' },
  );
}

function text(data: Record<string, unknown> | undefined, key: string): string {
  const value = data?.[key];
  if (typeof value === 'string' || typeof value === 'number') {
    return String(value);
  }
  throw new Error(`Expected ${key}`);
}

if (
  process.env['CI'] === 'true' &&
  process.env['BECOMUNA_DISPOSABLE'] !== '1'
) {
  throw new Error('CI must run the disposable API integration suite.');
}

void test(
  'PAP-03/04/05 admission application lifecycle on disposable migrations through 0078',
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
      kid: 'pap-lifecycle',
    };
    const jwks = createServer((_request, response) => {
      response.setHeader('content-type', 'application/json');
      response.end(JSON.stringify({ keys: [published] }));
    });
    await new Promise<void>((resolve) => jwks.listen(0, '127.0.0.1', resolve));
    const jwksPort = (jwks.address() as { port: number }).port;
    const app = await createApp(
      loadConfig({
        NODE_ENV: 'test',
        HOST: '127.0.0.1',
        PORT: '3000',
        LOG_LEVEL: 'error',
        DATABASE_URL: runtimeUrl,
        DATABASE_NAME: DATABASE,
        DB_POOL_MAX: '4',
        OIDC_ISSUER: ISSUER,
        OIDC_AUDIENCE: AUDIENCE,
        OIDC_JWKS_URI: `http://127.0.0.1:${jwksPort}/jwks`,
      }),
    );
    await app.listen({ host: '127.0.0.1', port: 0 });
    const port = (app.server.address() as { port: number }).port;
    const baseUrl = `http://127.0.0.1:${port}`;
    const credentials = credentialStore();
    const client = createBecomunaClient({
      baseUrl,
      accessToken: credentials.accessToken,
    });
    const idTokenFor = async (subject: string) =>
      new SignJWT({ sub: subject })
        .setProtectedHeader({ alg: 'RS256', kid: 'pap-lifecycle' })
        .setIssuer(ISSUER)
        .setAudience(AUDIENCE)
        .setIssuedAt()
        .setExpirationTime('1h')
        .sign(privateKey);
    const signIn = async (subject: string, organizationId: string) => {
      const session = await client.POST('/api/v1/auth/sessions', {
        body: { idToken: await idTokenFor(subject) },
      });
      assert.equal(session.response.status, 201);
      credentials.replace(text(session.data as Record<string, unknown>, 'credential'));
      client.use({
        onRequest({ request }) {
          request.headers.set('X-Becomuna-Organization', organizationId);
        },
      });
    };
    const key = 'pap-lifecycle-application';
    try {
      await signIn('outsider', HARBOR_ORG);
      const draft = await client.POST('/api/v1/application-drafts', {
        body: {
          deploymentId: HARBOR_DEPLOYMENT,
          personId: OUTSIDER_PERSON,
          idempotencyKey: key,
        },
      });
      assert.equal(draft.response.status, 200);
      assert.equal(text(draft.data as Record<string, unknown>, 'state'), 'draft');
      const applicationId = text(draft.data as Record<string, unknown>, 'applicationId');
      const submitted = await client.POST('/api/v1/applications', {
        body: {
          deploymentId: HARBOR_DEPLOYMENT,
          personId: OUTSIDER_PERSON,
          idempotencyKey: key,
        },
      });
      assert.equal(submitted.response.status, 200);
      assert.equal(
        text(submitted.data as Record<string, unknown>, 'state'),
        'submitted',
      );
      assert.equal(
        text(submitted.data as Record<string, unknown>, 'applicationId'),
        applicationId,
      );
      const detail = await client.GET('/api/v1/applications/{applicationId}', {
        params: { path: { applicationId } },
      });
      assert.equal(detail.response.status, 200);
      assert.equal(text(detail.data as Record<string, unknown>, 'state'), 'submitted');
      await signIn('staff-a', HARBOR_ORG);
      const review = await client.POST(
        '/api/v1/applications/{applicationId}/reviews',
        { params: { path: { applicationId } } },
      );
      assert.equal(review.response.status, 200);
      assert.equal(text(review.data as Record<string, unknown>, 'state'), 'under_review');
      const decision = await client.POST(
        '/api/v1/applications/{applicationId}/decisions',
        {
          params: { path: { applicationId } },
          body: {
            decision: 'admit',
            reason: 'PAP lifecycle acceptance.',
            idempotencyKey: 'pap-lifecycle-admit',
          },
        },
      );
      assert.equal(decision.response.status, 200);
      const offerId = text(decision.data as Record<string, unknown>, 'offerId');
      await signIn('outsider', HARBOR_ORG);
      const accepted = await client.POST(
        '/api/v1/admission-offers/{offerId}/responses',
        {
          params: { path: { offerId } },
          body: { response: 'accept' },
        },
      );
      assert.equal(accepted.response.status, 200);
      const readback = await client.GET('/api/v1/applications/{applicationId}', {
        params: { path: { applicationId } },
      });
      assert.equal(readback.response.status, 200);
      assert.equal(text(readback.data as Record<string, unknown>, 'offerId'), offerId);
      assert.equal(
        text(readback.data as Record<string, unknown>, 'offerState'),
        'accepted',
      );
      await signIn('outsider', HARBOR_ORG);
      const withdrawnDraft = await client.POST('/api/v1/application-drafts', {
        body: {
          deploymentId: HARBOR_DEPLOYMENT,
          personId: OUTSIDER_PERSON,
          idempotencyKey: 'pap-withdraw-draft',
        },
      });
      assert.equal(withdrawnDraft.response.status, 200);
      const withdrawId = text(
        withdrawnDraft.data as Record<string, unknown>,
        'applicationId',
      );
      const withdrawn = await client.POST(
        '/api/v1/applications/{applicationId}/withdrawal',
        { params: { path: { applicationId: withdrawId } } },
      );
      assert.equal(withdrawn.response.status, 200);
      assert.equal(
        text(withdrawn.data as Record<string, unknown>, 'state'),
        'withdrawn',
      );
    } finally {
      await app.close();
      await new Promise<void>((resolve) => jwks.close(() => resolve()));
    }
  },
);