import assert from 'node:assert/strict';
import test from 'node:test';
import { SignJWT } from 'jose';
import {
  createBecomunaClient,
  credentialStore,
} from '../../../../packages/sdk/src/index.js';
import {
  psql,
  resetDisposableDatabase,
  seedPublicationEvidence,
  startDisposableOidcApi,
} from './support/disposable-launch-harness.js';
import { pinnedTemplateReleaseInstallBody } from './support/pinned-template-release.js';

const DATABASE = 'becomuna_test_launch_versioned';
const ORGANIZATION = 'f1000000-0000-4000-8000-000000000001';
const DOCUMENT_VERSION = 'f5100000-0000-4000-8000-000000000003';
const HOSTNAME = 'harbor-versioned.example.test';
const PLATFORM_INSTALL = '/api/v1/platform/website-template-releases' as const;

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

void test(
  'API-E2E-09 Launch Studio: pinned install, brief compile, publication',
  {
    skip:
      process.env['BECOMUNA_DISPOSABLE'] === '1'
        ? false
        : 'disposable database not requested',
  },
  async () => {
    const runtimeUrl = resetDisposableDatabase(DATABASE);
    psql(DATABASE, seedPublicationEvidence(ORGANIZATION, DOCUMENT_VERSION));
    const { app, jwks, baseUrl, privateKey, issuer, audience } =
      await startDisposableOidcApi(DATABASE, runtimeUrl, 'launch-versioned');
    const signIn = async (subject: string) => {
      const credentials = credentialStore();
      const client = createBecomunaClient({
        baseUrl,
        accessToken: credentials.accessToken,
      });
      const idToken = await new SignJWT({ sub: subject })
        .setProtectedHeader({ alg: 'RS256', kid: 'launch-versioned' })
        .setIssuer(issuer)
        .setAudience(audience)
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
      const manager = await signIn('staff-a');
      const install = await manager.POST(PLATFORM_INSTALL, {
        body: pinnedTemplateReleaseInstallBody(),
      });
      assert.equal(install.response.status, 200);
      const templates = await manager.GET('/api/v1/website-templates');
      const versioned = templates.data?.find(
        (row) => row.code === 'editorial-study',
      );
      assert.ok(versioned?.versionId);
      assert.equal(
        (versioned.contract as { kind?: string }).kind,
        'becomuna-website-pack/v1',
      );
      const launchRes = await manager.POST(
        '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/launches',
        { params: { path: scope }, body: { idempotencyKey: 'versioned-launch' } },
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
          idempotencyKey: 'versioned-brief-1',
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
          idempotencyKey: 'versioned-decide',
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
            idempotencyKey: 'versioned-brand',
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
            idempotencyKey: 'versioned-website',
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
            idempotencyKey: 'versioned-revision-1',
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
            idempotencyKey: 'versioned-preview',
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
            idempotencyKey: 'versioned-approval',
          },
        },
      );
      assert.equal(review.response.status, 200);
      await manager.POST(
        '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites/{websiteId}/domains',
        {
          params: { path: { ...scope, websiteId } },
          body: { hostname: HOSTNAME, idempotencyKey: 'versioned-domain' },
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
          body: { idempotencyKey: 'versioned-publish-1' },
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
          idempotencyKey: 'versioned-brief-2',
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
          idempotencyKey: 'versioned-brief-3',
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
            idempotencyKey: 'versioned-revision-2',
          },
        },
      );
      assert.equal(fromBrief2.response.status, 200);
      const revisionId2 = fromBrief2.data?.id;
      assert.ok(revisionId2);
      assert.notEqual(revisionId2, revisionId);
      const review2 = await reviewer.POST(
        '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites/{websiteId}/revisions/{revisionId}/approval',
        {
          params: { path: { ...scope, websiteId, revisionId: revisionId2 } },
          body: {
            evidenceId: DOCUMENT_VERSION,
            idempotencyKey: 'versioned-approval-2',
          },
        },
      );
      assert.equal(review2.response.status, 200);
      const publication2 = await manager.POST(
        '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites/{websiteId}/revisions/{revisionId}/publication',
        {
          params: { path: { ...scope, websiteId, revisionId: revisionId2 } },
          body: { idempotencyKey: 'versioned-publish-2' },
        },
      );
      assert.equal(publication2.response.status, 200);
      const history = await manager.GET(
        '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites/{websiteId}/publications',
        { params: { path: { ...scope, websiteId } } },
      );
      assert.equal(history.response.status, 200);
      const ids = (history.data?.items ?? []).map((item) => item.id);
      assert.ok(ids.includes(publicationId));
      const publication2Id = publication2.data?.id;
      assert.ok(publication2Id && ids.includes(publication2Id));
      const live = await manager.GET('/api/v1/public/websites/{hostname}', {
        params: { path: { hostname: HOSTNAME } },
      });
      assert.equal(live.data?.revisionId, revisionId2);
    } finally {
      await app.close();
      await new Promise<void>((resolve) => jwks.close(() => resolve()));
    }
  },
);