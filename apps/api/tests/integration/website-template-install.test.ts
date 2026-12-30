import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { siteReleaseInstallPayload } from '../../../../packages/website-renderer/site-release.mjs';
import {
  adminPsql,
  disposableRun,
  startDisposableApi,
} from './support/disposable-api.js';
import {
  fileStore,
  grantAndAcceptRoles,
  uploadDocument,
} from './support/builders.js';

// Platform template installation (0107) and publication of every pack in the
// pinned composition release through the canonical public routes.
const DATABASE = 'becomuna_test_template_install';
const IDS = {
  organization: 'f1000000-0000-4000-8000-000000000001',
  operation: 'f1000000-0000-4000-8000-000000000006',
  site: 'f1000000-0000-4000-8000-000000000004',
  teacher: 'f1000000-0000-4000-8000-000000000021',
  staff: 'f1000000-0000-4000-8000-000000000026',
} as const;
const INSTALL =
  '/api/v1/organizations/{organizationId}/website-template-releases' as const;

const website = {
  format: 'website-templates-website/v1',
  id: 'harbor-learning',
  version: '1.0.0',
  name: 'Harbor Learning Collective',
  notice: 'Offerings and schedules are confirmed each term.',
  tagline: 'Learning by the water',
  items: [
    {
      id: 'welcome',
      kind: 'article',
      title: 'Welcome aboard',
      summary: 'Free classes for working adults.',
    },
    {
      id: 'boat-repair',
      kind: 'program',
      title: 'Boat repair basics',
      summary: 'Hands-on repair skills.',
      body: ['Eight evenings in the community workshop.'],
      person: 'kai',
    },
    {
      id: 'kai',
      kind: 'person',
      title: 'Kai Moreno',
      summary: 'Workshop lead.',
    },
  ],
  pages: [
    {
      id: 'home',
      intent: 'home',
      title: 'Welcome aboard',
      items: ['welcome', 'boat-repair'],
    },
    {
      id: 'programs',
      intent: 'collection',
      title: 'Programs',
      items: ['boat-repair'],
    },
    { id: 'people', intent: 'directory', title: 'Instructors', items: ['kai'] },
    {
      id: 'contact',
      intent: 'contact',
      title: 'Visit the workshop',
      description: 'Pier 4, open weekday evenings.',
    },
  ],
  nav: [
    { id: 'home' },
    { id: 'programs' },
    { id: 'people' },
    { id: 'contact' },
  ],
};
const brandTokens = {
  format: 'website-templates-brand/v1',
  id: 'harbor-brand',
  version: '1.0.0',
  typography: 'humanist-sans',
  colors: { ink: '#1f2933', canvas: '#ffffff', accent: '#0b6e4f' },
};

function psql(sql: string): string {
  return adminPsql(DATABASE, sql).trim();
}

function scalar(sql: string): string {
  return psql(sql);
}

// Labelled prerequisite: a reviewed evidence document for publication
// review. Document intake has no API yet (see test-inventory.json).
function field(row: unknown, key: string): string {
  const value = (row as Record<string, unknown> | undefined)?.[key];
  if (typeof value !== 'string' && typeof value !== 'number') {
    throw new Error(`Missing ${key} on ${JSON.stringify(row)}`);
  }
  return String(value);
}

async function session(publicAppOrigin?: string) {
  const files = fileStore();
  const api = await startDisposableApi({
    database: DATABASE,
    app: { ...files.options, siteAddressDomain: 'platform.example' },
    ...(publicAppOrigin ? { publicAppOrigin } : {}),
  });
  const signIn = async (subject: string) => {
    await api.signIn(subject);
  };
  return { api, files, client: api.client, signIn, close: api.close };
}

const headers = { 'X-Becomuna-Organization': IDS.organization };
const params = { path: { organizationId: IDS.organization } };

void test(
  'the pinned designs ship with the release; install replays, tamper and trust',
  disposableRun,
  async () => {
    const { client, signIn, close } = await session();
    try {
      await signIn('staff-a');
      const body = siteReleaseInstallPayload();
      assert.equal(body.packs.length, 11);
      // 0255 seeds the catalog: every design is offered before any install.
      const shipped = await client.GET('/api/v1/website-templates', {
        headers,
      });
      assert.equal(shipped.response.status, 200);
      for (const pack of body.packs) {
        const template = shipped.data?.find((row) => row.code === pack.code);
        assert.ok(template, pack.code);
        assert.deepEqual(template.contract, pack.contract);
      }
      const shippedVersions = body.packs.map(
        (pack) =>
          shipped.data?.find((row) => row.code === pack.code)?.versionId,
      );
      const before = Number(scalar('SELECT count(*) FROM website_templates'));

      for (const mutate of [
        (p: typeof body) => {
          p.manifestSha256 = 'f'.repeat(64);
        },
        (p: typeof body) => {
          (p.packs[0]!.contract['pack'] as Record<string, unknown>)[
            'displayName'
          ] = 'Changed';
        },
        (p: typeof body) => {
          (p.packs[0]!.contract['release'] as Record<string, unknown>)[
            'fileSha256'
          ] = 'a'.repeat(64);
        },
        (p: typeof body) => {
          p.packs[0]!.contract['kind'] = 'becomuna-website-pack/v1';
        },
      ]) {
        const changed = structuredClone(body);
        mutate(changed);
        const refused = await client.POST(INSTALL, {
          params,
          headers,
          body: changed,
        });
        assert.equal(refused.response.status, 422, String(mutate));
      }
      assert.equal(
        Number(scalar('SELECT count(*) FROM website_templates')),
        before,
      );

      const installed = await client.POST(INSTALL, { params, headers, body });
      assert.equal(
        installed.response.status,
        200,
        JSON.stringify(installed.error ?? installed.data),
      );
      const rows = installed.data?.installed ?? [];
      assert.deepEqual(
        rows.map((row) => row.code),
        body.packs.map((pack) => pack.code),
      );
      // Installing the release that shipped changes nothing.
      assert.ok(rows.every((row) => row.replayed && row.revision === 7));
      assert.deepEqual(
        rows.map((row) => row.versionId),
        shippedVersions,
      );
      const replay = await client.POST(INSTALL, { params, headers, body });
      assert.equal(replay.response.status, 200);
      assert.ok((replay.data?.installed ?? []).every((row) => row.replayed));
      assert.deepEqual(
        (replay.data?.installed ?? []).map((row) => row.versionId),
        rows.map((row) => row.versionId),
      );
      // A curated subset of the same release is still trusted and replays.
      const subset = await client.POST(INSTALL, {
        params,
        headers,
        body: { ...body, packs: body.packs.slice(0, 2) },
      });
      assert.equal(subset.response.status, 200);
      assert.ok((subset.data?.installed ?? []).every((row) => row.replayed));

      const listed = await client.GET('/api/v1/website-templates', {
        headers,
      });
      assert.equal(listed.response.status, 200);
      for (const pack of body.packs) {
        const template = listed.data?.find((row) => row.code === pack.code);
        assert.ok(template, pack.code);
        assert.deepEqual(template.contract, pack.contract);
      }
      assert.equal(
        scalar(
          `SELECT count(*) FROM website_template_versions
           WHERE state = 'published' AND contract->>'kind' = 'becomuna-website-pack/v2'`,
        ),
        '11',
      );
      assert.equal(
        scalar(
          `SELECT count(*) FROM website_template_versions
           WHERE contract->>'kind' = 'becomuna-website-pack/v2'`,
        ),
        '77',
      );
      // The migration is the record of the shipped designs; a replay writes
      // no audit event.
      assert.equal(
        scalar(
          `SELECT count(*) FROM audit_events
           WHERE action = 'website_template_version.published'`,
        ),
        '0',
      );

      // The database trust check is independent of the API validator.
      const contract = JSON.stringify(body.packs[0]!.contract).replaceAll(
        "'",
        "''",
      );
      assert.equal(
        scalar(
          `SELECT becomuna_auth.ws06_trusted_template_release('${contract}'::jsonb)`,
        ),
        't',
      );
      for (const change of [
        `jsonb_set(c, '{kind}', '"becomuna-website-pack/v1"')`,
        `jsonb_set(c, '{release,manifestSha256}', '"${'e'.repeat(64)}"')`,
        // 1.16.0 is also trusted, but only with its own source and digest.
        `jsonb_set(c, '{release,version}', '"1.16.0"')`,
        `jsonb_set(c, '{release,version}', '"1.18.0"')`,
        `c - 'packSha256'`,
      ]) {
        assert.equal(
          scalar(
            `SELECT becomuna_auth.ws06_trusted_template_release(${change})
             FROM (SELECT '${contract}'::jsonb AS c) source`,
          ),
          'f',
          change,
        );
      }
    } finally {
      await close();
    }
  },
);

void test(
  'a renderer upgrade installs a new revision and retires the old one',
  disposableRun,
  async () => {
    const { client, signIn, close } = await session();
    try {
      await signIn('staff-a');
      const body = siteReleaseInstallPayload();
      const first = await client.POST(INSTALL, { params, headers, body });
      assert.equal(first.response.status, 200);
      // Simulate a classic pack installed under an earlier renderer: same
      // pack file, different renderer identity and version id.
      const stale = 'f5100000-0000-4000-8000-0000000000a1';
      psql(`UPDATE website_template_versions v
         SET id = '${stale}',
             contract = jsonb_set(v.contract, '{renderer,adapterSha256}',
               to_jsonb(repeat('0', 64)))
         FROM website_templates t
         WHERE t.id = v.template_id AND t.code = 'classic' AND v.state = 'published'`);
      const upgraded = await client.POST(INSTALL, { params, headers, body });
      assert.equal(
        upgraded.response.status,
        200,
        JSON.stringify(upgraded.error ?? upgraded.data),
      );
      for (const row of upgraded.data?.installed ?? []) {
        if (row.code === 'classic') {
          assert.equal(row.replayed, false);
          assert.equal(row.revision, 8);
          assert.notEqual(row.versionId, stale);
        } else {
          assert.equal(row.replayed, true, row.code);
        }
      }
      assert.equal(
        scalar(
          `SELECT state FROM website_template_versions WHERE id = '${stale}'`,
        ),
        'retired',
      );
      const listed = await client.GET('/api/v1/website-templates', {
        headers,
      });
      const classic = (listed.data ?? []).filter(
        (row) => row.code === 'classic',
      );
      assert.equal(classic.length, 1);
      assert.deepEqual(
        classic[0]?.contract,
        body.packs.find((pack) => pack.code === 'classic')?.contract,
      );
      const replay = await client.POST(INSTALL, { params, headers, body });
      assert.ok(
        (replay.data?.installed ?? []).every((row) => row.replayed),
        'a repeated install replays',
      );
    } finally {
      await close();
    }
  },
);

void test(
  'organization manager without the platform permission cannot install',
  disposableRun,
  async () => {
    const { client, signIn, close } = await session();
    try {
      psql(`DELETE FROM role_assignments
         WHERE person_id = '${IDS.staff}'
           AND role_id = (SELECT id FROM roles WHERE code = 'platform_operator')`);
      await signIn('staff-a');
      const before = scalar('SELECT count(*) FROM website_template_versions');
      const denied = await client.POST(INSTALL, {
        params,
        headers,
        body: siteReleaseInstallPayload(),
      });
      // The service checks both capabilities before the database permission
      // gate and conceals the operation, so the denial is exactly 404.
      assert.equal(denied.response.status, 404);
      assert.equal(denied.error?.code, 'not_found');
      await signIn('teacher-a');
      const teacher = await client.POST(INSTALL, {
        params,
        headers,
        body: siteReleaseInstallPayload(),
      });
      assert.equal(teacher.response.status, 404);
      assert.equal(teacher.error?.code, 'not_found');
      assert.equal(
        scalar('SELECT count(*) FROM website_template_versions'),
        before,
      );
    } finally {
      await close();
    }
  },
);

void test(
  'every installed pack previews, publishes and serves publicly',
  disposableRun,
  async () => {
    const { api, files, client, signIn, close } = await session();
    try {
      // Publication evidence and an independent reviewer, through the API.
      await signIn('staff-a');
      const evidence = await uploadDocument(api, files, {
        organizationId: IDS.organization,
        operationId: IDS.operation,
        title: 'Publication review',
        bytes: Buffer.from('Harbor publication review evidence'),
        key: 'template-install-evidence',
      });
      await grantAndAcceptRoles(api, {
        organizationId: IDS.organization,
        grantor: 'staff-a',
        grantee: 'teacher-a',
        personId: IDS.teacher,
        grants: [
          {
            assignmentId: 'f5100000-0000-4000-8000-000000000099',
            roleCode: 'organization_administrator',
            scopeKind: 'organization',
            scopeId: IDS.organization,
          },
        ],
      });
      await signIn('staff-a');
      const body = siteReleaseInstallPayload();
      const installed = await client.POST(INSTALL, { params, headers, body });
      assert.equal(installed.response.status, 200);
      const path = {
        organizationId: IDS.organization,
        operationId: IDS.operation,
        siteId: IDS.site,
      };
      const brand = await client.POST(
        '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/brands',
        {
          params: { path },
          headers,
          body: {
            name: 'Harbor design system',
            tokens: brandTokens,
            parentVersionId: null,
            idempotencyKey: 'template-install-brand',
          },
        },
      );
      assert.equal(brand.response.status, 200);
      const brandVersionId = field(brand.data, 'versionId');

      const claimedNames = await client.POST(
        '/api/v1/organizations/{organizationId}/sites/{siteId}/route-identity',
        {
          params: {
            path: { organizationId: IDS.organization, siteId: IDS.site },
          },
          headers,
          body: { organizationSlug: 'harbor-designs', siteSlug: 'main' },
        },
      );
      assert.equal(claimedNames.response.status, 200);

      const published: Array<{ code: string; hostname: string; id: string }> =
        [];
      for (const row of installed.data?.installed ?? []) {
        const site = await client.POST(
          '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites',
          {
            params: { path },
            headers,
            body: {
              name: `Harbor on ${row.code}`,
              idempotencyKey: `template-install-website-${row.code}`,
            },
          },
        );
        assert.equal(site.response.status, 200, row.code);
        const websiteId = field(site.data, 'id');
        const revision = await client.POST(
          '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites/{websiteId}/revisions',
          {
            params: { path: { ...path, websiteId } },
            headers,
            body: {
              templateVersionId: row.versionId,
              brandVersionId,
              content: { website },
              idempotencyKey: `template-install-revision-${row.code}`,
            },
          },
        );
        assert.equal(revision.response.status, 200, row.code);
        const revisionId = field(revision.data, 'id');
        const grant = await client.POST(
          '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites/{websiteId}/revisions/{revisionId}/preview-grants',
          {
            params: { path: { ...path, websiteId, revisionId } },
            headers,
            body: {
              expiresAt: new Date(Date.now() + 300_000).toISOString(),
              idempotencyKey: `template-install-preview-${row.code}`,
            },
          },
        );
        assert.equal(grant.response.status, 200, row.code);
        const preview = await client.GET('/api/v1/public/website-preview', {
          headers: { 'X-Becomuna-Preview-Token': field(grant.data, 'token') },
        });
        assert.equal(preview.response.status, 200, row.code);
        const rendered = (
          preview.data as { content?: { renderedWebsite?: unknown } }
        ).content?.renderedWebsite as Record<string, unknown> | undefined;
        assert.ok(rendered, row.code);
        assert.match(String(rendered['html']), /Harbor Learning Collective/);
        assert.match(String(rendered['definitionDigest']), /^[a-f0-9]{64}$/);

        const hostname = `${row.code}.templates.example.test`;
        const domain = await client.POST(
          '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites/{websiteId}/domains',
          {
            params: { path: { ...path, websiteId } },
            headers,
            body: {
              hostname,
              idempotencyKey: `template-install-domain-${row.code}`,
            },
          },
        );
        assert.equal(domain.response.status, 200, row.code);
        await signIn('teacher-a');
        const review = await client.POST(
          '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites/{websiteId}/revisions/{revisionId}/approval',
          {
            params: { path: { ...path, websiteId, revisionId } },
            headers,
            body: {
              evidenceId: evidence.versionId,
              idempotencyKey: `template-install-review-${row.code}`,
            },
          },
        );
        assert.equal(review.response.status, 200, row.code);
        await signIn('staff-a');
        const publication = await client.POST(
          '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites/{websiteId}/revisions/{revisionId}/publication',
          {
            params: { path: { ...path, websiteId, revisionId } },
            headers,
            body: {
              idempotencyKey: `template-install-publication-${row.code}`,
            },
          },
        );
        assert.equal(publication.response.status, 200, row.code);
        published.push({ code: row.code, hostname, id: websiteId });
      }
      assert.equal(published.length, 11);

      // The studio read: the site's websites and a website's saved revisions.
      const sites = await client.GET(
        '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites',
        { params: { path, query: { limit: 50 } }, headers },
      );
      assert.equal(sites.response.status, 200);
      for (const item of published) {
        const listed = sites.data?.items.find((entry) => entry.id === item.id);
        assert.equal(listed?.latestRevision, 1, item.code);
        assert.equal(listed?.publishedRevision, 1, item.code);
      }
      const revisions = await client.GET(
        '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites/{websiteId}/revisions',
        { params: { path: { ...path, websiteId: published[0]!.id } }, headers },
      );
      assert.equal(revisions.response.status, 200);
      assert.equal(revisions.data?.items.length, 1);
      const saved = revisions.data.items[0];
      assert.ok(saved);
      assert.equal(saved.revision, 1);
      assert.equal(saved.published, true);
      assert.equal(saved.brandVersionId, brandVersionId);
      assert.deepEqual(saved.content, { website });
      assert.deepEqual(saved.brandTokens, brandTokens);

      // The studio's draft rendering: nothing is saved, the pinned renderer
      // validates the draft strictly, and only a design pack draws it.
      const DRAFT =
        '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/website-draft-renderings' as const;
      const draftBody = {
        templateVersionId: installed.data!.installed[0]!.versionId,
        brandTokens,
        content: { website },
      };
      const before = psql('SELECT count(*) FROM website_revisions');
      const drawn = await client.POST(DRAFT, {
        params: { path },
        headers,
        body: draftBody,
      });
      assert.equal(drawn.response.status, 200);
      assert.match(drawn.data?.html ?? '', /Harbor Learning Collective/);
      assert.match(drawn.data?.definitionDigest ?? '', /^[a-f0-9]{64}$/);
      assert.doesNotMatch(drawn.data?.html ?? '', /Harbor offering/);

      // Unpublished preview shows the same open offering a visitor will see,
      // without a hostname and without PUBLIC_APP_ORIGIN.
      const windowId = 'f5100000-0000-4000-8000-0000000000aa';
      psql(`INSERT INTO registration_windows(id,deployment_id,opens_at,closes_at,audience,eligibility,state)
         VALUES('${windowId}','f1000000-0000-4000-8000-000000000010',now()-interval '1 day',now()+interval '9 days','open','{}','open')`);
      const boundWebsite = {
        ...website,
        pages: website.pages.map((page) =>
          page.id === 'programs'
            ? { ...page, offerings: 'open-registration' as const }
            : page,
        ),
      };
      const liveDraft = await client.POST(DRAFT, {
        params: { path },
        headers,
        body: { ...draftBody, content: { website: boundWebsite } },
      });
      assert.equal(liveDraft.response.status, 200);
      assert.match(liveDraft.data?.html ?? '', /Harbor offering/);
      assert.match(
        liveDraft.data?.html ?? '',
        /https:\/\/preview\.becomuna\.invalid\/discover\/f1000000-0000-4000-8000-000000000010/,
      );
      // The offering also opens its own class detail page.
      const classPage =
        /id="site-page-offering-f1000000-0000-4000-8000-000000000010"[^>]*data-wt-intent="detail"/;
      assert.match(liveDraft.data?.html ?? '', classPage);
      assert.doesNotMatch(drawn.data?.html ?? '', classPage);
      assert.equal(psql('SELECT count(*) FROM website_revisions'), before);
      const boundRevision = await client.POST(
        '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites/{websiteId}/revisions',
        {
          params: { path: { ...path, websiteId: published[0]!.id } },
          headers,
          body: {
            templateVersionId: installed.data!.installed[0]!.versionId,
            brandVersionId,
            content: { website: boundWebsite },
            idempotencyKey: 'template-install-bound-revision',
          },
        },
      );
      assert.equal(boundRevision.response.status, 200);
      const boundGrant = await client.POST(
        '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites/{websiteId}/revisions/{revisionId}/preview-grants',
        {
          params: {
            path: {
              ...path,
              websiteId: published[0]!.id,
              revisionId: field(boundRevision.data, 'id'),
            },
          },
          headers,
          body: {
            expiresAt: new Date(Date.now() + 300_000).toISOString(),
            idempotencyKey: 'template-install-bound-preview',
          },
        },
      );
      assert.equal(boundGrant.response.status, 200);
      const boundPreview = await client.GET('/api/v1/public/website-preview', {
        headers: {
          'X-Becomuna-Preview-Token': field(boundGrant.data, 'token'),
        },
      });
      assert.equal(boundPreview.response.status, 200);
      const boundHtml = String(
        (
          (
            boundPreview.data as {
              content?: { renderedWebsite?: { html?: string } };
            }
          ).content?.renderedWebsite ?? {}
        ).html ?? '',
      );
      assert.match(boundHtml, /Harbor offering/);
      assert.match(boundHtml, classPage);
      psql(`DELETE FROM registration_windows WHERE id='${windowId}'`);
      const invalid = await client.POST(DRAFT, {
        params: { path },
        headers,
        body: { ...draftBody, content: { website, siteStory: {} } },
      });
      assert.equal(invalid.response.status, 422);
      const unknownDesign = await client.POST(DRAFT, {
        params: { path },
        headers,
        body: {
          ...draftBody,
          templateVersionId: 'f5100000-0000-4000-8000-0000000000ff',
        },
      });
      assert.equal(unknownDesign.response.status, 404);

      // Site Story reuse: none recorded, granted, replayed, then revoked.
      const CONSENT =
        '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/site-story-consent' as const;
      const none = await client.GET(CONSENT, { params: { path }, headers });
      assert.equal(none.response.status, 200);
      assert.deepEqual(none.data, {
        granted: false,
        consentId: null,
        decision: null,
        recordedAt: null,
      });
      const grant = { granted: true, idempotencyKey: 'site-story-grant' };
      const granted = await client.POST(CONSENT, {
        params: { path },
        headers,
        body: grant,
      });
      assert.equal(granted.response.status, 200);
      assert.equal(granted.data?.granted, true);
      const replayed = await client.POST(CONSENT, {
        params: { path },
        headers,
        body: grant,
      });
      assert.deepEqual(replayed.data, granted.data);
      const changed = await client.POST(CONSENT, {
        params: { path },
        headers,
        body: { ...grant, granted: false },
      });
      assert.equal(changed.response.status, 409);
      const read = await client.GET(CONSENT, { params: { path }, headers });
      assert.deepEqual(read.data, granted.data);
      const revoked = await client.POST(CONSENT, {
        params: { path },
        headers,
        body: { granted: false, idempotencyKey: 'site-story-revoke' },
      });
      assert.equal(revoked.data?.decision, 'revoked');
      assert.equal(revoked.data?.granted, false);

      // The site's story: none, saved trimmed, read back, then removed.
      const STORY =
        '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/site-story' as const;
      const noStory = await client.GET(STORY, { params: { path }, headers });
      assert.deepEqual(noStory.data, { story: null, updatedAt: null });
      const savedStory = await client.PUT(STORY, {
        params: { path },
        headers,
        body: { story: '  Started in a boathouse in 1998.  ' },
      });
      assert.equal(savedStory.response.status, 200);
      assert.equal(savedStory.data?.story, 'Started in a boathouse in 1998.');
      const readStory = await client.GET(STORY, { params: { path }, headers });
      assert.deepEqual(readStory.data, savedStory.data);
      const tooLong = await client.PUT(STORY, {
        params: { path },
        headers,
        body: { story: 'x'.repeat(2001) },
      });
      assert.equal(tooLong.response.status, 400);
      const removedStory = await client.PUT(STORY, {
        params: { path },
        headers,
        body: { story: null },
      });
      assert.deepEqual(removedStory.data, { story: null, updatedAt: null });

      // A site outside the learner's workspace is not found, as for every
      // launch-scoped read.
      await signIn('learner-a');
      const deniedStory = await client.GET(STORY, {
        params: { path },
        headers,
      });
      assert.equal(deniedStory.response.status, 404);
      const deniedConsent = await client.GET(CONSENT, {
        params: { path },
        headers,
      });
      assert.equal(deniedConsent.response.status, 404);
      const deniedRecord = await client.POST(CONSENT, {
        params: { path },
        headers,
        body: { granted: true, idempotencyKey: 'site-story-learner' },
      });
      assert.equal(deniedRecord.response.status, 404);
      const deniedDraft = await client.POST(DRAFT, {
        params: { path },
        headers,
        body: draftBody,
      });
      assert.equal(deniedDraft.response.status, 404);
      const deniedRevisions = await client.GET(
        '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites/{websiteId}/revisions',
        { params: { path: { ...path, websiteId: published[0]!.id } }, headers },
      );
      assert.equal(deniedRevisions.response.status, 404);
      const deniedSites = await client.GET(
        '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites',
        { params: { path }, headers },
      );
      assert.equal(deniedSites.response.status, 404);
      await signIn('staff-a');

      // Publishing assigned the default addresses, verified but closed: this
      // site has no launch approval.
      assert.equal(
        psql(`SELECT string_agg(hostname||'='||state,',' ORDER BY hostname)
           FROM website_domains WHERE hostname LIKE '%.platform.example'`),
        'harbor-designs--main.platform.example=verified,harbor-designs.platform.example=verified',
      );
      // Controlled fixture for domain verification and launch approval, not a
      // live DNS assertion.
      psql(`UPDATE website_domains SET state='active',verified_at=now()
         WHERE hostname LIKE '%.templates.example.test'
            OR hostname LIKE '%.platform.example'`);
      const digests = new Set<string>();
      for (const item of published) {
        const pack = body.packs.find((entry) => entry.code === item.code)!;
        const read = await client.GET('/api/v1/public/websites/{hostname}', {
          params: { path: { hostname: item.hostname } },
        });
        assert.equal(read.response.status, 200, item.code);
        const data = read.data as Record<string, unknown>;
        assert.deepEqual(data['templateContract'], pack.contract, item.code);
        const rendered = (data['content'] as Record<string, unknown>)[
          'renderedWebsite'
        ] as Record<string, unknown>;
        assert.match(String(rendered['html']), /Harbor Learning Collective/);
        digests.add(String(rendered['definitionDigest']));
      }
      // Each pack yields its own rendered definition of the same content.
      assert.equal(digests.size, 11);

      // A website made from a template is given a default address and opens
      // there: the organization's name for the first, both names for the next.
      const defaults = await Promise.all(
        published.slice(0, 3).map(async ({ id }) => {
          const read = await client.GET(
            '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites/{websiteId}/address',
            { params: { path: { ...path, websiteId: id } }, headers },
          );
          return read.data?.siteAddress;
        }),
      );
      assert.deepEqual(defaults, [
        'harbor-designs.platform.example',
        'harbor-designs--main.platform.example',
        null,
      ]);
      const opened = await client.GET('/api/v1/public/websites/{hostname}', {
        params: { path: { hostname: 'harbor-designs.platform.example' } },
      });
      assert.equal(opened.response.status, 200);
      assert.equal(opened.data?.websiteId, published[0]!.id);
      assert.ok(opened.data?.content['renderedWebsite']);

      // Its pages open at addresses of their own.
      assert.equal(opened.data?.hostPages, true);
      const pages = '/public/websites/harbor-designs.platform.example/pages/';
      const home = await fetch(api.baseUrl + pages + 'home');
      assert.equal(home.status, 200);
      assert.equal(home.headers.get('x-frame-options'), 'SAMEORIGIN');
      const html = await home.text();
      assert.match(html, /Harbor Learning Collective/);
      assert.ok(html.includes(`href="${pages}people"`));
      assert.ok(
        html.includes(
          `href="https://harbor-designs.platform.example${pages}home"`,
        ),
      );
      assert.equal((await fetch(api.baseUrl + pages + 'none')).status, 404);
      const unknown = await fetch(
        api.baseUrl + pages.replace('harbor-designs', 'nobody') + 'home',
      );
      assert.equal(unknown.status, 404);

      // The institutional publication probe, over real HTTP and unsigned.
      const probe = (websiteId: string) =>
        promisify(execFile)(
          process.execPath,
          [
            'scripts/check-institution-publication.mjs',
            api.baseUrl,
            'harbor-designs.platform.example',
            websiteId,
          ],
          { cwd: fileURLToPath(new URL('../../../../', import.meta.url)) },
        );
      const verified = JSON.parse(
        (await probe(published[0]!.id)).stdout,
      ) as Record<string, unknown>;
      assert.deepEqual(verified, {
        apiOrigin: api.baseUrl,
        hostname: 'harbor-designs.platform.example',
        websiteId: published[0]!.id,
        publicationId: opened.data?.publicationId,
        revisionId: opened.data?.revisionId,
        revision: opened.data?.revision,
        publishedAt: opened.data?.publishedAt,
        status: 'publication_readback_verified',
      });
      await assert.rejects(
        probe(published[1]!.id),
        /Unexpected website identity/,
      );
    } finally {
      await close();
    }
  },
);

void test(
  'a published picture is served from private storage until it is replaced or withdrawn',
  disposableRun,
  async (t) => {
    const { api, files, client, signIn, close } = await session(
      'https://app.platform.example',
    );
    try {
      await signIn('staff-a');
      const evidence = await uploadDocument(api, files, {
        organizationId: IDS.organization,
        operationId: IDS.operation,
        title: 'Publication review',
        bytes: Buffer.from('Harbor picture review evidence'),
        key: 'hosted-media-evidence',
      });
      await grantAndAcceptRoles(api, {
        organizationId: IDS.organization,
        grantor: 'staff-a',
        grantee: 'teacher-a',
        personId: IDS.teacher,
        grants: [
          {
            assignmentId: 'f5100000-0000-4000-8000-000000000098',
            roleCode: 'organization_administrator',
            scopeKind: 'organization',
            scopeId: IDS.organization,
          },
        ],
      });
      // The launch approval stands, so each published website has an address.
      const site = {
        organizationId: IDS.organization,
        operationId: IDS.operation,
        siteId: IDS.site,
      };
      await signIn('teacher-a');
      const asked = await client.POST(
        '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/launch-approval/requests',
        {
          params: { path: site },
          headers,
          body: { idempotencyKey: 'hosted-media-launch' },
        },
      );
      assert.equal(asked.response.status, 200);
      const launch = {
        params: { path: { applicationId: asked.data?.applicationId ?? '' } },
      };
      await signIn('staff-a');
      const approved = await client.POST(
        '/api/v1/platform/launch-approvals/{applicationId}/decision',
        {
          ...launch,
          body: {
            decision: 'approved',
            note: null,
            idempotencyKey: 'hosted-media-launch-approve',
          },
        },
      );
      assert.equal(approved.data?.state, 'approved');
      const installed = await client.POST(INSTALL, {
        params,
        headers,
        body: siteReleaseInstallPayload(),
      });
      assert.equal(installed.response.status, 200);
      const templateVersionId = field(
        installed.data?.installed.find(({ code }) => code === 'community'),
        'versionId',
      );
      const brand = await client.POST(
        '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/brands',
        {
          params: { path: site },
          headers,
          body: {
            name: 'Harbor picture brand',
            tokens: brandTokens,
            parentVersionId: null,
            idempotencyKey: 'hosted-media-brand',
          },
        },
      );
      assert.equal(brand.response.status, 200);
      const brandVersionId = field(brand.data, 'versionId');

      const png = Buffer.from(
        '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415408d763f8cfc0f01f00050001ff89993d1d0000000049454e44ae426082',
        'hex',
      );
      const stored = new Map<string, Buffer>();
      const upload = async (name: string, bytes: Buffer) => {
        files.serve(bytes, 'image/png');
        const sha256 = createHash('sha256').update(bytes).digest('hex');
        const begun = await client.POST('/api/v1/files/uploads', {
          headers,
          body: {
            operationId: IDS.operation,
            contentType: 'image/png',
            size: bytes.length,
            sha256,
            idempotencyKey: `hosted-media-${name}`,
          },
        });
        assert.equal(begun.response.status, 200, name);
        const uploadId = field(begun.data, 'uploadId');
        const target = {
          params: { path: { operationId: IDS.operation, uploadId } },
          headers,
        };
        for (const step of ['complete', 'activate'] as const) {
          const done = await client.POST(
            `/api/v1/operations/{operationId}/files/uploads/{uploadId}/${step}`,
            target,
          );
          assert.equal(done.response.status, 200, `${name} ${step}`);
        }
        stored.set(uploadId, bytes);
        return { uploadId, sha256 };
      };
      const first = await upload('first', png);
      const second = await upload(
        'second',
        Buffer.concat([png, Buffer.from([0])]),
      );

      const create = async (name: string) => {
        const made = await client.POST(
          '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites',
          {
            params: { path: site },
            headers,
            body: { name, idempotencyKey: `hosted-media-website-${name}` },
          },
        );
        assert.equal(made.response.status, 200, name);
        return field(made.data, 'id');
      };
      const draft = async (
        websiteId: string,
        key: string,
        uploadId: string,
      ) => {
        const saved = await client.POST(
          '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites/{websiteId}/revisions',
          {
            params: { path: { ...site, websiteId } },
            headers,
            body: {
              templateVersionId,
              brandVersionId,
              content: { website },
              media: [{ uploadId, purpose: 'hero' }],
              idempotencyKey: `hosted-media-revision-${key}`,
            },
          },
        );
        assert.equal(saved.response.status, 200, key);
        return field(saved.data, 'id');
      };
      const publish = async (
        websiteId: string,
        key: string,
        revisionId: string,
      ) => {
        const target = {
          params: { path: { ...site, websiteId, revisionId } },
          headers,
        };
        await signIn('teacher-a');
        const review = await client.POST(
          '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites/{websiteId}/revisions/{revisionId}/approval',
          {
            ...target,
            body: {
              evidenceId: evidence.versionId,
              idempotencyKey: `hosted-media-review-${key}`,
            },
          },
        );
        assert.equal(review.response.status, 200, key);
        await signIn('staff-a');
        const publication = await client.POST(
          '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites/{websiteId}/revisions/{revisionId}/publication',
          {
            ...target,
            body: { idempotencyKey: `hosted-media-publication-${key}` },
          },
        );
        assert.equal(publication.response.status, 200, key);
        const read = await client.GET(
          '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/websites/{websiteId}/address',
          { params: { path: { ...site, websiteId } }, headers },
        );
        return field(read.data, 'address');
      };

      // Page and picture reads go to the private provider over the network;
      // everything else in this test reaches the running API as usual.
      const { fetch: network } = globalThis;
      t.mock.method(
        globalThis,
        'fetch',
        (input: string | URL | Request, init?: RequestInit) => {
          const url = new URL(input instanceof Request ? input.url : input);
          if (!url.hostname.endsWith('.r2.cloudflarestorage.com'))
            return network(input, init);
          const bytes = stored.get(url.pathname.split('/').at(-1) ?? '');
          return Promise.resolve(
            bytes
              ? new Response(new Uint8Array(bytes), {
                  headers: {
                    'content-type': 'image/png',
                    'content-length': String(bytes.length),
                  },
                })
              : new Response(null, { status: 404 }),
          );
        },
      );
      const open = (
        hostname: string,
        item?: { uploadId: string; sha256: string },
      ) =>
        fetch(
          `${api.baseUrl}/public/websites/${hostname}/` +
            (item ? `media/${item.uploadId}/${item.sha256}` : 'pages/home'),
        );

      const harborId = await create('harbor');
      const otherId = await create('other');
      const harbor = await publish(
        harborId,
        'one',
        await draft(harborId, 'one', first.uploadId),
      );
      const page = await (await open(harbor)).text();
      assert.ok(
        page.includes(
          `src="/public/websites/${harbor}/media/${first.uploadId}/${first.sha256}"`,
        ),
      );
      const served = await open(harbor, first);
      assert.equal(served.status, 200);
      assert.deepEqual(Buffer.from(await served.arrayBuffer()), png);

      // Another published website does not open it.
      const other = await publish(
        otherId,
        'other',
        await draft(otherId, 'other', second.uploadId),
      );
      assert.notEqual(other, harbor);
      assert.equal((await open(other, second)).status, 200);
      assert.equal((await open(other, first)).status, 404);

      // A saved replacement is not public until it is published.
      const next = await draft(harborId, 'two', second.uploadId);
      assert.equal((await open(harbor, second)).status, 404);
      assert.equal(await publish(harborId, 'two', next), harbor);
      assert.equal((await open(harbor, second)).status, 200);
      assert.equal((await open(harbor, first)).status, 404);

      // Ending the launch approval closes the website and its pictures.
      const ended = await client.POST(
        '/api/v1/platform/launch-approvals/{applicationId}/withdrawal',
        {
          ...launch,
          body: {
            reason: 'Closed for the test.',
            idempotencyKey: 'hosted-media-launch-end',
          },
        },
      );
      assert.equal(ended.data?.state, 'withdrawn');
      assert.equal((await open(harbor, second)).status, 404);
    } finally {
      await close();
    }
  },
);
