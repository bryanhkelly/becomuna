import assert from 'node:assert/strict';
import test from 'node:test';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import {
  createBecomunaClient,
  credentialStore,
} from '../../../../packages/sdk/src/index.js';
import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config.js';
import {
  pinnedTemplateReleaseInstallBody,
  pinnedTemplateReleaseDirectory,
} from './support/pinned-template-release.js';
import {
  psql,
  resetDisposableDatabase,
  startDisposableOidcApi,
} from './support/disposable-launch-harness.js';

const DATABASE = 'becomuna_test_template_install';
const ORGANIZATION = 'f1000000-0000-4000-8000-000000000001';
const PLATFORM_INSTALL = '/api/v1/platform/website-template-releases' as const;

type InstalledPackRow = {
  code: string;
  replayed: boolean;
};

void test(
  'platform registry install: pinned release, idempotent replay, discovery',
  { skip: process.env['BECOMUNA_DISPOSABLE'] === '1' ? false : 'disposable database not requested' },
  async () => {
    assert.ok(pinnedTemplateReleaseDirectory());
    const runtimeUrl = resetDisposableDatabase(DATABASE);
    const { app, jwks, baseUrl, privateKey } = await startDisposableOidcApi(
      DATABASE,
      runtimeUrl,
    );
    try {
      const credentials = credentialStore();
      const client = createBecomunaClient({
        baseUrl,
        accessToken: credentials.accessToken,
      });
      const idToken = await new SignJWT({ sub: 'staff-a' })
        .setProtectedHeader({ alg: 'RS256', kid: 'template-install' })
        .setIssuer('https://identity.test.becomuna.local')
        .setAudience('becomuna-api')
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
      const body = pinnedTemplateReleaseInstallBody();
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
      await app.close();
      await new Promise<void>((resolve) => jwks.close(() => resolve()));
    }
  },
);

void test(
  'platform registry install: manager without platform grant is denied',
  { skip: process.env['BECOMUNA_DISPOSABLE'] === '1' ? false : 'disposable database not requested' },
  async () => {
    const runtimeUrl = resetDisposableDatabase(DATABASE);
    psql(
      DATABASE,
      `DELETE FROM role_assignments
       WHERE person_id = 'f1000000-0000-4000-8000-000000000026'
         AND role_id = (SELECT id FROM roles WHERE code = 'platform_operator')`,
    );
    const { app, jwks, baseUrl, privateKey } = await startDisposableOidcApi(
      DATABASE,
      runtimeUrl,
      'template-install',
    );
    try {
      const credentials = credentialStore();
      const client = createBecomunaClient({
        baseUrl,
        accessToken: credentials.accessToken,
      });
      const idToken = await new SignJWT({ sub: 'staff-a' })
        .setProtectedHeader({ alg: 'RS256', kid: 'template-install' })
        .setIssuer('https://identity.test.becomuna.local')
        .setAudience('becomuna-api')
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
        body: pinnedTemplateReleaseInstallBody(),
      });
      assert.ok([403, 404].includes(denied.response.status));
    } finally {
      await app.close();
      await new Promise<void>((resolve) => jwks.close(() => resolve()));
    }
  },
);