import { execFileSync } from 'node:child_process';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { exportJWK, generateKeyPair } from 'jose';
import type { FastifyInstance } from 'fastify';
import { createApp } from '../../../src/app.js';
import { loadConfig } from '../../../src/config.js';

const ISSUER = 'https://identity.test.becomuna.local';
const AUDIENCE = 'becomuna-api';
const PASSWORD = 'foundation-test';
const suppliedRuntimeUrl = process.env['BECOMUNA_RUNTIME_URL'];
const adminUrl = process.env['BECOMUNA_ADMIN_URL'];
const root = new URL('../../../../../', import.meta.url);

const forbiddenDatabases = new Set([
  'becomuna_v1',
  'becomuna_dev',
  'becomuna_integration',
]);

function assertDisposable(name: string): void {
  if (forbiddenDatabases.has(name) || !name.startsWith('becomuna_test_')) {
    throw new Error(`Refusing to use database ${name}.`);
  }
  if (process.env['BECOMUNA_DISPOSABLE'] !== '1') {
    throw new Error('BECOMUNA_DISPOSABLE=1 is required.');
  }
}

export function psql(database: string, sql: string, file?: string): string {
  if (database !== 'postgres') {
    assertDisposable(database);
  }
  const args = [
    '-v',
    'ON_ERROR_STOP=1',
    '-X',
    '-q',
    ...(file ? ['-f', file] : ['-At', '-c', sql]),
  ];
  if (adminUrl) {
    const url = new URL(adminUrl);
    url.pathname = `/${database}`;
    return execFileSync('psql', [...args, '-d', url.toString()], {
      encoding: 'utf8',
    }).trim();
  }
  return execFileSync(
    'sudo',
    ['-u', 'postgres', 'psql', ...args, '-d', database],
    { encoding: 'utf8' },
  ).trim();
}

/** Migrate disposable catalog and apply api foundation seed; returns runtime DATABASE_URL. */
export function resetDisposableDatabase(database: string): string {
  assertDisposable(database);
  if (suppliedRuntimeUrl && !adminUrl) {
    throw new Error('An explicit admin URL is required with a runtime URL.');
  }
  psql('postgres', `DROP DATABASE IF EXISTS ${database} WITH (FORCE)`);
  psql('postgres', `CREATE DATABASE ${database}`);
  const migrationUrl = new URL(adminUrl ?? 'postgresql:///');
  migrationUrl.pathname = `/${database}`;
  execFileSync(process.execPath, ['scripts/db-migrate.mjs'], {
    cwd: fileURLToPath(root),
    env: {
      ...process.env,
      MIGRATION_DATABASE_URL: adminUrl
        ? migrationUrl.toString()
        : `postgresql:///${database}`,
      BECOMUNA_ALLOW_DATABASE_MIGRATION: '1',
    },
    stdio: 'ignore',
  });
  if (!suppliedRuntimeUrl) {
    psql(
      database,
      `DO $$ BEGIN
         CREATE ROLE becomuna_api_runtime LOGIN
           NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT;
       EXCEPTION WHEN duplicate_object THEN NULL;
       END $$;
       ALTER ROLE becomuna_api_runtime PASSWORD '${PASSWORD}';
       GRANT becomuna_app TO becomuna_api_runtime;`,
    );
  }
  psql(
    database,
    `GRANT CONNECT ON DATABASE ${database} TO becomuna_api_runtime`,
  );
  psql(
    database,
    '',
    fileURLToPath(
      new URL(
        'packages/database/schema/fixtures/api_foundation_seed.sql',
        root,
      ),
    ),
  );
  const runtime = new URL(
    suppliedRuntimeUrl ??
      `postgresql://becomuna_api_runtime:${PASSWORD}@127.0.0.1:5432/`,
  );
  runtime.pathname = `/${database}`;
  return runtime.toString();
}

export function seedPublicationEvidence(
  organizationId: string,
  documentVersionId: string,
): string {
  return `INSERT INTO assets(id,owner_id,storage_key,mime_type,digest,rights_state)
     VALUES('f5100000-0000-4000-8000-000000000001','${organizationId}',
       'launch/review.pdf','application/pdf',repeat('a',64),'owned');
   INSERT INTO documents(id,owner_id,title,classification)
     VALUES('f5100000-0000-4000-8000-000000000002','${organizationId}',
       'Publication review','internal');
   INSERT INTO document_versions(id,document_id,revision,asset_id,digest)
     VALUES('${documentVersionId}','f5100000-0000-4000-8000-000000000002',1,
       'f5100000-0000-4000-8000-000000000001',repeat('a',64));`;
}

export async function startDisposableOidcApi(
  database: string,
  runtimeUrl: string,
  kid = 'launch-test',
): Promise<{
  app: FastifyInstance;
  jwks: Server;
  baseUrl: string;
  privateKey: Awaited<ReturnType<typeof generateKeyPair>>['privateKey'];
  issuer: string;
  audience: string;
}> {
  const { publicKey, privateKey } = await generateKeyPair('RS256', {
    extractable: true,
  });
  const published = {
    ...(await exportJWK(publicKey)),
    alg: 'RS256',
    use: 'sig',
    kid,
  };
  const jwks = createServer((_request, response) => {
    response.setHeader('content-type', 'application/json');
    response.end(JSON.stringify({ keys: [published] }));
  });
  await new Promise<void>((resolve) => {
    jwks.listen(0, '127.0.0.1', resolve);
  });
  const jwksPort = (jwks.address() as AddressInfo).port;
  const app = await createApp(
    loadConfig({
      NODE_ENV: 'test',
      HOST: '127.0.0.1',
      PORT: '3000',
      LOG_LEVEL: 'error',
      DATABASE_URL: runtimeUrl,
      DATABASE_NAME: database,
      DB_POOL_MAX: '4',
      OIDC_ISSUER: ISSUER,
      OIDC_AUDIENCE: AUDIENCE,
      OIDC_JWKS_URI: `http://127.0.0.1:${jwksPort}/jwks`,
    }),
  );
  await app.listen({ host: '127.0.0.1', port: 0 });
  const port = (app.server.address() as AddressInfo).port;
  return {
    app,
    jwks,
    baseUrl: `http://127.0.0.1:${port}`,
    privateKey,
    issuer: ISSUER,
    audience: AUDIENCE,
  };
}
