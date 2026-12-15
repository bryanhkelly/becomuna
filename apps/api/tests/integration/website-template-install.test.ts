import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import {
  createBecomunaClient,
  credentialStore,
} from '../../../../packages/sdk/src/index.js';
import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config.js';
import {
  rendererIdentity,
  sha256,
} from '../../../../packages/website-renderer/identity.mjs';
import { validateTemplateRelease } from '../../../../packages/website-renderer/release.mjs';
import type { TemplateReleasePlan } from '../../../../packages/website-renderer/release.d.mts';

const DATABASE = 'becomuna_test_template_install';
const ISSUER = 'https://identity.test.becomuna.local';
const AUDIENCE = 'becomuna-api';
const PASSWORD = 'foundation-test';
const enabled = process.env['BECOMUNA_DISPOSABLE'] === '1';
const suppliedRuntimeUrl = process.env['BECOMUNA_RUNTIME_URL'];
const adminUrl = process.env['BECOMUNA_ADMIN_URL'];
const ORGANIZATION = 'f1000000-0000-4000-8000-000000000001';
const PLATFORM_INSTALL = '/api/v1/platform/website-template-releases' as const;

type InstalledPackRow = {
  code: string;
  replayed: boolean;
};

type FixturePack = Record<string, unknown> & { id: string; version: string };
type RendererFixtures = { packs: FixturePack[] };

const fixture = JSON.parse(
  readFileSync(
    new URL(
      '../../../../packages/website-renderer/fixtures.json',
      import.meta.url,
    ),
    'utf8',
  ),
) as RendererFixtures;
const revision = 'c'.repeat(40);

function psql(database: string, sql: string, file?: string): string {
  const command = [
    '-v',
    'ON_ERROR_STOP=1',
    '-X',
    '-q',
    ...(file ? ['-f', file] : ['-At', '-c', sql]),
  ];
  if (adminUrl) {
    const url = new URL(adminUrl);
    url.pathname = `/${database}`;
    return execFileSync('psql', [...command, '-d', url.toString()], {
      encoding: 'utf8',
    }).trim();
  }
  return execFileSync(
    'sudo',
    ['-u', 'postgres', 'psql', ...command, '-d', database],
    { encoding: 'utf8' },
  ).trim();
}

const root = new URL('../../../../', import.meta.url);

function resetDatabase(): string {
  psql('postgres', `DROP DATABASE IF EXISTS ${DATABASE} WITH (FORCE)`);
  psql('postgres', `CREATE DATABASE ${DATABASE}`);
  const migrationUrl = new URL(adminUrl ?? 'postgresql:///');
  migrationUrl.pathname = `/${DATABASE}`;
  execFileSync(process.execPath, ['scripts/db-migrate.mjs'], {
    cwd: fileURLToPath(root),
    env: {
      ...process.env,
      MIGRATION_DATABASE_URL: adminUrl
        ? migrationUrl.toString()
        : `postgresql:///${DATABASE}`,
      BECOMUNA_ALLOW_DATABASE_MIGRATION: '1',
    },
    stdio: 'ignore',
  });
  if (!suppliedRuntimeUrl) {
    psql(
      DATABASE,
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
    DATABASE,
    `GRANT CONNECT ON DATABASE ${DATABASE} TO becomuna_api_runtime`,
  );
  psql(
    DATABASE,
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
  runtime.pathname = `/${DATABASE}`;
  return runtime.toString();
}

function prepareRelease(directory: string) {
  const entries = fixture.packs.map((pack) => {
    const file = `${pack.id}.json`;
    const bytes = JSON.stringify(pack);
    writeFileSync(join(directory, file), bytes);
    return {
      id: pack.id,
      version: pack.version,
      file,
      sha256: sha256(bytes),
    };
  });
  const manifest = {
    format: 'becomuna-template-release/v1' as const,
    releaseId: 'candidate-portfolio',
    version: '0.1.0',
    sourceRevision: revision,
    renderer: rendererIdentity(),
    packs: entries,
  };
  const bytes = JSON.stringify(manifest);
  writeFileSync(join(directory, 'manifest.json'), bytes);
  return {
    manifestSha256: sha256(bytes),
    sourceRevision: revision,
  };
}

async function startClient(runtimeUrl: string) {
  const { publicKey, privateKey } = await generateKeyPair('RS256', {
    extractable: true,
  });
  const published = {
    ...(await exportJWK(publicKey)),
    alg: 'RS256',
    use: 'sig',
    kid: 'template-install',
  };
  const jwks = createServer((_request, response) => {
    response.setHeader('content-type', 'application/json');
    response.end(JSON.stringify({ keys: [published] }));
  });
  await new Promise<void>((resolve) => {
    jwks.listen(0, '127.0.0.1', resolve);
  });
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
      OIDC_JWKS_URI: `http://127.0.0.1:${(jwks.address() as AddressInfo).port}/jwks`,
    }),
  );
  await app.listen({ host: '127.0.0.1', port: 0 });
  const { port } = app.server.address() as AddressInfo;
  return {
    app,
    jwks,
    baseUrl: `http://127.0.0.1:${port}`,
    privateKey,
  };
}

void test(
  'platform registry install: validated release, idempotent replay, discovery',
  { skip: enabled ? false : 'disposable database not requested' },
  async () => {
    const runtimeUrl = resetDatabase();
    const directory = mkdtempSync(join(tmpdir(), 'becomuna-template-release-'));
    const approval = prepareRelease(directory);
    const plan: TemplateReleasePlan = validateTemplateRelease(
      directory,
      approval,
    );
    const packs = plan.packs.map((pack) => ({
      code: pack.id,
      displayName: pack.id,
      contract: pack.contract,
    }));
    const { app, jwks, baseUrl, privateKey } = await startClient(runtimeUrl);
    try {
      const credentials = credentialStore();
      const client = createBecomunaClient({
        baseUrl,
        accessToken: credentials.accessToken,
      });
      const idToken = await new SignJWT({ sub: 'staff-a' })
        .setProtectedHeader({ alg: 'RS256', kid: 'template-install' })
        .setIssuer(ISSUER)
        .setAudience(AUDIENCE)
        .setIssuedAt()
        .setExpirationTime('1h')
        .sign(privateKey);
      const session = await client.POST('/api/v1/auth/sessions', {
        body: { idToken },
      });
      assert.equal(session.response.status, 201);
      const credential = session.data?.['credential'];
      assert.ok(typeof credential === 'string');
      credentials.replace(credential);
      client.use({
        onRequest({ request }) {
          request.headers.set('X-Becomuna-Organization', ORGANIZATION);
        },
      });
      const body = { ...approval, packs };
      const installed = await client.POST(PLATFORM_INSTALL, { body });
      assert.equal(
        installed.response.status,
        200,
        JSON.stringify(installed.error ?? installed.data),
      );
      const installedRows = (installed.data?.installed ??
        []) as InstalledPackRow[];
      assert.equal(installedRows.length, 2);
      assert.ok(installedRows.some((row) => !row.replayed));
      const replay = await client.POST(PLATFORM_INSTALL, { body });
      assert.equal(replay.response.status, 200);
      const replayRows = (replay.data?.installed ?? []) as InstalledPackRow[];
      assert.ok(replayRows.every((row) => row.replayed));
      const listed = await client.GET('/api/v1/website-templates');
      assert.equal(listed.response.status, 200);
      const codes = (listed.data ?? []).map((row) => row.code);
      assert.ok(codes.includes('editorial-study'));
      assert.ok(codes.includes('compact-study'));
    } finally {
      rmSync(directory, { recursive: true, force: true });
      await app.close();
      await new Promise<void>((resolve) => jwks.close(() => resolve()));
    }
  },
);

void test(
  'platform registry install: manager without platform grant is denied',
  { skip: enabled ? false : 'disposable database not requested' },
  async () => {
    const runtimeUrl = resetDatabase();
    const directory = mkdtempSync(join(tmpdir(), 'becomuna-template-release-'));
    const approval = prepareRelease(directory);
    const plan: TemplateReleasePlan = validateTemplateRelease(
      directory,
      approval,
    );
    const packs = plan.packs.map((pack) => ({
      code: pack.id,
      displayName: pack.id,
      contract: pack.contract,
    }));
    psql(
      DATABASE,
      `DELETE FROM role_assignments
       WHERE person_id = 'f1000000-0000-4000-8000-000000000026'
         AND role_id = (SELECT id FROM roles WHERE code = 'platform_operator')`,
    );
    const { app, jwks, baseUrl, privateKey } = await startClient(runtimeUrl);
    try {
      const credentials = credentialStore();
      const client = createBecomunaClient({
        baseUrl,
        accessToken: credentials.accessToken,
      });
      const idToken = await new SignJWT({ sub: 'staff-a' })
        .setProtectedHeader({ alg: 'RS256', kid: 'template-install' })
        .setIssuer(ISSUER)
        .setAudience(AUDIENCE)
        .setIssuedAt()
        .setExpirationTime('1h')
        .sign(privateKey);
      const session = await client.POST('/api/v1/auth/sessions', {
        body: { idToken },
      });
      assert.equal(session.response.status, 201);
      const credential = session.data?.['credential'];
      assert.ok(typeof credential === 'string');
      credentials.replace(credential);
      client.use({
        onRequest({ request }) {
          request.headers.set('X-Becomuna-Organization', ORGANIZATION);
        },
      });
      const denied = await client.POST(PLATFORM_INSTALL, {
        body: { ...approval, packs },
      });
      assert.ok([403, 404].includes(denied.response.status));
    } finally {
      rmSync(directory, { recursive: true, force: true });
      await app.close();
      await new Promise<void>((resolve) => jwks.close(() => resolve()));
    }
  },
);
