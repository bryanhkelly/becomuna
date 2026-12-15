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

const DATABASE = 'becomuna_test_launch_scenario_a';
const ISSUER = 'https://identity.test.becomuna.local';
const AUDIENCE = 'becomuna-api';
const PASSWORD = 'foundation-test';
const enabled = process.env['BECOMUNA_DISPOSABLE'] === '1';
const suppliedRuntimeUrl = process.env['BECOMUNA_RUNTIME_URL'];
const adminUrl = process.env['BECOMUNA_ADMIN_URL'];
const ORGANIZATION = 'f1000000-0000-4000-8000-000000000001';
const DOCUMENT_VERSION = 'f5100000-0000-4000-8000-000000000003';
const HOSTNAME = 'scenario-a.example.test';
const PLATFORM_INSTALL =
  '/api/v1/platform/website-template-releases' as const;

const scope = {
  organizationId: ORGANIZATION,
  operationId: 'f1000000-0000-4000-8000-000000000006',
  siteId: 'f1000000-0000-4000-8000-000000000004',
};

const known = (value: unknown) => ({
  state: 'known' as const,
  value,
  basis: 'user_confirmed' as const,
});

const requiredBriefPaths = [
  'institution.name',
  'audience.primary',
  'hero.headline',
  'about.summary',
  'contact.callToAction',
  'brand.primaryColor',
] as const;

type FixturePack = Record<string, unknown> & { id: string; version: string };
const fixture = JSON.parse(
  readFileSync(
    new URL(
      '../../../../packages/website-renderer/fixtures.json',
      import.meta.url,
    ),
    'utf8',
  ),
) as { packs: FixturePack[] };
const sourceRevision = 'e'.repeat(40);

function psql(database: string, sql: string, file?: string): string {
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
  psql(
    DATABASE,
    `INSERT INTO assets(id,owner_id,storage_key,mime_type,digest,rights_state)
       VALUES('f5100000-0000-4000-8000-000000000001','${ORGANIZATION}',
         'launch/review.pdf','application/pdf',repeat('a',64),'owned');
     INSERT INTO documents(id,owner_id,title,classification)
       VALUES('f5100000-0000-4000-8000-000000000002','${ORGANIZATION}',
         'Publication review','internal');
     INSERT INTO document_versions(id,document_id,revision,asset_id,digest)
       VALUES('${DOCUMENT_VERSION}','f5100000-0000-4000-8000-000000000002',1,
         'f5100000-0000-4000-8000-000000000001',repeat('a',64));`,
  );
  const runtime = new URL(
    suppliedRuntimeUrl ??
      `postgresql://becomuna_api_runtime:${PASSWORD}@127.0.0.1:5432/`,
  );
  runtime.pathname = `/${DATABASE}`;
  return runtime.toString();
}

function prepareTemplateRelease(directory: string) {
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
    releaseId: 'scenario-a-portfolio',
    version: '0.1.0',
    sourceRevision,
    renderer: rendererIdentity(),
    packs: entries,
  };
  const bytes = JSON.stringify(manifest);
  writeFileSync(join(directory, 'manifest.json'), bytes);
  const approval = {
    manifestSha256: sha256(bytes),
    sourceRevision,
  };
  const plan: TemplateReleasePlan = validateTemplateRelease(directory, approval);
  return {
    ...approval,
    packs: plan.packs.map((pack) => ({
      code: pack.id,
      displayName: pack.id,
      contract: pack.contract,
    })),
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
    kid: 'scenario-a',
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
  'Scenario A: brief, versioned compile, renderer preview, publication and republish',
  { skip: enabled ? false : 'disposable database not requested' },
  async () => {
    const runtimeUrl = resetDatabase();
    const releaseDir = mkdtempSync(join(tmpdir(), 'scenario-a-release-'));
    const release = prepareTemplateRelease(releaseDir);
    const { app, jwks, baseUrl, privateKey } = await startClient(runtimeUrl);
    const signIn = async (subject: string) => {
      const credentials = credentialStore();
      const client = createBecomunaClient({
        baseUrl,
        accessToken: credentials.accessToken,
      });
      const idToken = await new SignJWT({ sub: subject })
        .setProtectedHeader({ alg: 'RS256', kid: 'scenario-a' })
        .setIssuer(ISSUER)
        .setAudience(AUDIENCE)
        .setIssuedAt()
        .setExpirationTime('1h')
        .sign(privateKey);
      const session = await client.POST('/api/v1/auth/sessions', {
        body: { idToken },
      });
      assert.equal(session.response.status, 201, subject);
      const credential = session.data?.['credential'];
      assert.ok(typeof credential === 'string');
      credentials.replace(credential);
      client.use({
        onRequest({ request }) {
          request.headers.set('X-Becomuna-Organization', ORGANIZATION);
        },
      });
      return client;
    };
    try {
      const platform = await signIn('staff-a');
      const install = await platform.POST(PLATFORM_INSTALL, { body: release });
      assert.equal(install.response.status, 200);
      const templates = await platform.GET('/api/v1/website-templates');
      const versioned = templates.data?.find(
        (row) => row.code === 'editorial-study',
      );
      assert.ok(versioned?.versionId);
      assert.equal(
        (versioned.contract as { kind?: string }).kind,
        'becomuna-website-pack/v1',
      );
      const manager = platform;
      const launchRes = await manager.POST(
        '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/launches',
        { params: { path: scope }, body: { idempotencyKey: 'scenario-a-launch' } },
      );
      assert.equal(launchRes.response.status, 200);
      const launchId = launchRes.data?.id;
      assert.ok(launchId);
      const path = { ...scope, launchId };
      await manager.POST(
        '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/launches/{launchId}/workspace',
        { params: { path } },
      );
      const website = { ...path, workstream: 'website_brand' as const };
      const stream =
        '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/launches/{launchId}/workstreams/{workstream}';
      const revised = await manager.POST(`${stream}/brief-revisions`, {
        params: { path: website },
        body: {
          changes: {
            set: {
              'institution.name': known('Harbor Evening Institute'),
              'audience.primary': known('Working adults'),
              'hero.headline': known('Learn after work'),
              'hero.summary': known('Evening classes that fit real schedules.'),
              'about.summary': known(
                'Harbor Evening Institute serves adults balancing work and study.',
              ),
              'contact.callToAction': known('Request information'),
              'brand.primaryColor': known('#1a2b3c'),
              'programs.featured': known(['Bookkeeping basics', 'Spanish 1']),
            },
            clear: [],
          },
          expectedRevision: 0,
          idempotencyKey: 'scenario-a-brief-1',
        },
      });
      assert.equal(revised.response.status, 200);
      let workstreamRevision = revised.data?.revision;
      assert.ok(workstreamRevision);
      const decided = await manager.POST(`${stream}/decisions`, {
        params: { path: website },
        body: {
          paths: [...requiredBriefPaths],
          expectedRevision: workstreamRevision,
          idempotencyKey: 'scenario-a-decide',
        },
      });
      assert.equal(decided.response.status, 200);
      workstreamRevision = decided.data?.revision;
      assert.ok(workstreamRevision);
      const reviewReady = await manager.POST(`${stream}/transitions`, {
        params: { path: website },
        body: {
          state: 'ready_for_review',
          expectedRevision: workstreamRevision,
        },
      });
      assert.equal(reviewReady.response.status, 200);
      workstreamRevision = reviewReady.data?.revision;
      assert.ok(workstreamRevision);
      const approved = await manager.POST(`${stream}/transitions`, {
        params: { path: website },
        body: { state: 'approved', expectedRevision: workstreamRevision },
      });
      assert.equal(approved.response.status, 200);
      const briefRevision = approved.data?.briefRevision;
      assert.ok(briefRevision);
      workstreamRevision = approved.data?.revision;
      assert.ok(workstreamRevision);
      const brand = await manager.POST(
        '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/brands',
        {
          params: { path: scope },
          body: {
            name: 'Harbor Evening Institute',
            tokens: {
              primary: '#1a2b3c',
              surface: '#ffffff',
              ink: '#111111',
              font: 'serif',
            },
            parentVersionId: null,
            idempotencyKey: 'scenario-a-brand',
          },
        },
      );
      assert.equal(brand.response.status, 200);
      const brandVersionId = brand.data?.versionId;
      assert.ok(brandVersionId);
      const websiteRes = await manager.POST(
        '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites',
        {
          params: { path: scope },
          body: {
            name: 'Harbor public site',
            idempotencyKey: 'scenario-a-website',
          },
        },
      );
      assert.equal(websiteRes.response.status, 200);
      const websiteId = websiteRes.data?.id;
      assert.ok(websiteId);
      const fromBrief = await manager.POST(
        '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/launches/{launchId}/websites/{websiteId}/revisions/from-brief',
        {
          params: { path: { ...path, websiteId } },
          body: {
            templateVersionId: versioned.versionId,
            brandVersionId,
            briefRevision,
            idempotencyKey: 'scenario-a-revision-1',
          },
        },
      );
      assert.equal(
        fromBrief.response.status,
        200,
        JSON.stringify(fromBrief.error),
      );
      const revisionId = fromBrief.data?.id;
      assert.ok(revisionId);
      const previewGrant = await manager.POST(
        '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites/{websiteId}/revisions/{revisionId}/preview-grants',
        {
          params: { path: { ...scope, websiteId, revisionId } },
          body: {
            expiresAt: new Date(Date.now() + 120_000).toISOString(),
            idempotencyKey: 'scenario-a-preview',
          },
        },
      );
      assert.equal(previewGrant.response.status, 200);
      const previewToken = previewGrant.data?.token;
      assert.ok(previewToken);
      const preview = await manager.GET('/api/v1/public/website-preview', {
        headers: { 'X-Becomuna-Preview-Token': previewToken },
      });
      assert.equal(preview.response.status, 200);
      const rendered = preview.data?.content as {
        renderedWebsite?: { pages?: unknown[] };
      };
      assert.ok(rendered.renderedWebsite);
      assert.ok(Array.isArray(rendered.renderedWebsite.pages));
      assert.ok(rendered.renderedWebsite.pages.length >= 1);
      psql(
        DATABASE,
        `INSERT INTO role_assignments(
           id,person_id,role_id,scope_id,valid_from
         ) VALUES(
           'f5000000-0000-4000-8000-000000000099',
           'f1000000-0000-4000-8000-000000000021',
           'f1000000-0000-4000-8000-0000000000e6',
           'f1000000-0000-4000-8000-0000000000e1',now()
         ) ON CONFLICT DO NOTHING`,
      );
      const reviewer = await signIn('teacher-a');
      const review = await reviewer.POST(
        '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites/{websiteId}/revisions/{revisionId}/approval',
        {
          params: { path: { ...scope, websiteId, revisionId } },
          body: {
            evidenceId: DOCUMENT_VERSION,
            idempotencyKey: 'scenario-a-approval',
          },
        },
      );
      assert.equal(review.response.status, 200);
      await manager.POST(
        '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites/{websiteId}/domains',
        {
          params: { path: { ...scope, websiteId } },
          body: { hostname: HOSTNAME, idempotencyKey: 'scenario-a-domain' },
        },
      );
      psql(
        DATABASE,
        `UPDATE website_domains SET state='active', verified_at=now()
         WHERE hostname='${HOSTNAME}'`,
      );
      const publication = await manager.POST(
        '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites/{websiteId}/revisions/{revisionId}/publication',
        {
          params: { path: { ...scope, websiteId, revisionId } },
          body: { idempotencyKey: 'scenario-a-publish-1' },
        },
      );
      assert.equal(publication.response.status, 200);
      const publicationId = publication.data?.id;
      assert.ok(publicationId);
      const published = await manager.GET('/api/v1/public/websites/{hostname}', {
        params: { path: { hostname: HOSTNAME } },
      });
      assert.equal(published.response.status, 200);
      assert.equal(published.data?.revisionId, revisionId);
      const headlineRevision = await manager.POST(`${stream}/brief-revisions`, {
        params: { path: website },
        body: {
          changes: {
            set: { 'hero.headline': known('Advance your career at night') },
            clear: [],
          },
          expectedRevision: workstreamRevision,
          idempotencyKey: 'scenario-a-brief-2',
        },
      });
      assert.equal(headlineRevision.response.status, 409);
      const secondBrief = await manager.POST(`${stream}/brief-revisions`, {
        params: { path: website },
        body: {
          changes: {
            set: {
              'hero.summary': known('Flexible evening credentials for workers.'),
            },
            clear: [],
          },
          expectedRevision: workstreamRevision,
          idempotencyKey: 'scenario-a-brief-3',
        },
      });
      assert.equal(secondBrief.response.status, 200);
      const briefRevision2 = secondBrief.data?.briefRevision;
      assert.ok(briefRevision2 && briefRevision2 > briefRevision);
      const fromBrief2 = await manager.POST(
        '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/launches/{launchId}/websites/{websiteId}/revisions/from-brief',
        {
          params: { path: { ...path, websiteId } },
          body: {
            templateVersionId: versioned.versionId,
            brandVersionId,
            briefRevision: briefRevision2,
            idempotencyKey: 'scenario-a-revision-2',
          },
        },
      );
      assert.equal(fromBrief2.response.status, 200);
      const revisionId2 = fromBrief2.data?.id;
      assert.notEqual(revisionId2, revisionId);
      const review2 = await reviewer.POST(
        '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites/{websiteId}/revisions/{revisionId}/approval',
        {
          params: { path: { ...scope, websiteId, revisionId: revisionId2! } },
          body: {
            evidenceId: DOCUMENT_VERSION,
            idempotencyKey: 'scenario-a-approval-2',
          },
        },
      );
      assert.equal(review2.response.status, 200);
      const publication2 = await manager.POST(
        '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites/{websiteId}/revisions/{revisionId}/publication',
        {
          params: { path: { ...scope, websiteId, revisionId: revisionId2! } },
          body: { idempotencyKey: 'scenario-a-publish-2' },
        },
      );
      assert.equal(publication2.response.status, 200);
      const history = await manager.GET(
        '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites/{websiteId}/publications',
        { params: { path: { ...scope, websiteId } } },
      );
      assert.equal(history.response.status, 200);
      const ids = (history.data?.items ?? []).map((item) => item.id);
      assert.ok(publicationId && ids.includes(publicationId));
      assert.ok(ids.includes(publication2.data?.id ?? ''));
      const live = await manager.GET('/api/v1/public/websites/{hostname}', {
        params: { path: { hostname: HOSTNAME } },
      });
      assert.equal(live.data?.revisionId, revisionId2);
    } finally {
      rmSync(releaseDir, { recursive: true, force: true });
      await app.close();
      await new Promise<void>((resolve) => jwks.close(() => resolve()));
    }
  },
);