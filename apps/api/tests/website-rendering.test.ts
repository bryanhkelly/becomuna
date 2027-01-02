import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { projectRenderedWebsite } from '../src/modules/launch/website-rendering.js';
import { buildInstalledSiteContract } from '../../../packages/website-renderer/site-renderer.mjs';

function bytes(name: string) {
  return readFileSync(
    new URL('../../../packages/website-renderer/' + name, import.meta.url),
  );
}
function digest(value: Buffer | string) {
  return createHash('sha256').update(value).digest('hex');
}
// Fixture identities follow the release validator's canonical JSON ordering.
function canonical(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  const entries = Object.entries(value).sort(([a], [b]) =>
    a < b ? -1 : a > b ? 1 : 0,
  );
  return (
    '{' +
    entries
      .map(([key, item]) => JSON.stringify(key) + ':' + canonical(item))
      .join(',') +
    '}'
  );
}
interface Fixture {
  website: Record<string, unknown>;
  brand: Record<string, unknown>;
  content: Record<string, unknown>[];
}
const data = JSON.parse(bytes('fixtures.json').toString('utf8')) as {
  packs: Record<string, unknown>[];
  fixtures: Fixture[];
};
function snapshot(fixture: Fixture, pack: Record<string, unknown>) {
  return {
    template_contract: {
      kind: 'becomuna-website-pack/v1',
      renderer: {
        version: '0.1.0',
        schemaSha256: digest(bytes('schema.json')),
        rendererSha256: digest(bytes('renderer.mjs')),
        bindingSha256: digest(bytes('snapshot.mjs')),
        identitySha256: digest(bytes('identity.mjs')),
      },
      release: {
        id: 'synthetic-release',
        version: '0.1.0',
        sourceRevision: 'a'.repeat(40),
        manifestSha256: 'b'.repeat(64),
        fileSha256: digest(JSON.stringify(pack)),
      },
      pack,
      packSha256: digest(canonical(pack)),
    },
    brand_tokens: fixture.brand,
    content: { website: fixture.website, content: fixture.content },
    media: [],
  };
}

void test('actual Launch readback projection uses the installed renderer and rejects overrides', () => {
  const fixture = data.fixtures[0]!;
  const pack = data.packs[0]!;
  const row = snapshot(fixture, pack);
  const preview = projectRenderedWebsite(row, []);
  const publication = projectRenderedWebsite(row, []);
  assert.deepEqual(preview, publication);
  assert.ok(preview);
  const rendered = preview['renderedWebsite'] as {
    html: string;
    definitionDigest: string;
  };
  assert.match(rendered.html, /about:srcdoc#site-page-offerings/);
  assert.match(rendered.html, /Content-Security-Policy/);
  assert.match(rendered.definitionDigest, /^[a-f0-9]{64}$/);
  assert.notDeepEqual(
    projectRenderedWebsite(snapshot(fixture, data.packs[1]!), []),
    preview,
  );
  assert.equal(
    projectRenderedWebsite(
      { ...row, template_contract: { purpose: 'adult-learning' } },
      [],
    ),
    null,
  );
  assert.throws(() =>
    projectRenderedWebsite(
      { ...row, content: { ...row.content, renderedWebsite: 'untrusted' } },
      [],
    ),
  );
  assert.throws(() =>
    projectRenderedWebsite(
      {
        ...row,
        template_contract: { ...row.template_contract, pack: data.packs[1]! },
      },
      [],
    ),
  );
});

void test('unknown versioned packs cannot downgrade to the legacy renderer', () => {
  const row = snapshot(data.fixtures[0]!, data.packs[0]!);
  assert.throws(
    () =>
      projectRenderedWebsite(
        {
          ...row,
          template_contract: { kind: 'becomuna-website-pack/v3' },
        },
        [],
      ),
    /pinned website renderer or revision is unavailable/,
  );
});

const compositionWebsite = {
  format: 'website-templates-website/v1',
  id: 'synthetic-learning',
  version: '1.0.0',
  name: 'Synthetic Learning Commons',
  notice: 'Offerings are confirmed each term.',
  items: [
    {
      id: 'welcome',
      kind: 'article',
      title: 'Learn together',
      summary: 'Free classes for adults.',
    },
    {
      id: 'writing',
      kind: 'program',
      title: 'Writing workshop',
      summary: 'Eight evenings.',
    },
  ],
  pages: [
    { id: 'home', intent: 'home', title: 'Learn together', items: ['welcome'] },
    {
      id: 'programs',
      intent: 'collection',
      title: 'Programs',
      items: ['writing'],
    },
  ],
  nav: [{ id: 'home' }, { id: 'programs' }],
};
const compositionBrand = {
  format: 'website-templates-brand/v1',
  id: 'synthetic-brand',
  version: '1.0.0',
  colors: { ink: '#1f2933', canvas: '#ffffff', accent: '#0b6e4f' },
};
function compositionRow(packId: string) {
  return {
    template_contract: buildInstalledSiteContract(packId) as Record<
      string,
      unknown
    >,
    brand_tokens: compositionBrand,
    content: { website: compositionWebsite } as Record<string, unknown>,
    media: [],
  };
}

void test('composition preview binds live offerings without a published origin', () => {
  const row = {
    ...compositionRow('classic'),
    content: {
      website: {
        ...compositionWebsite,
        pages: compositionWebsite.pages.map((page) =>
          page.id === 'programs'
            ? { ...page, offerings: 'open-registration' }
            : page,
        ),
      },
    },
  };
  const preview = projectRenderedWebsite(row, [], {
    appOrigin: 'https://preview.becomuna.invalid',
    timeZone: 'UTC',
    response: {
      items: [
        {
          deploymentId: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
          title: 'Harbor offering',
          description: 'Open registration.',
          creditEligible: false,
          startsAt: null,
          endsAt: null,
          registrationClosesAt: null,
          prices: [],
          action: { path: '/discover/aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee' },
          entry: {
            policy: 'admission',
            step: 'apply',
            label: 'Apply',
            opensAt: null,
            closesAt: null,
          },
        },
      ],
    },
  });
  const rendered = preview?.['renderedWebsite'] as { html: string } | undefined;
  assert.ok(rendered);
  assert.match(rendered.html, /Harbor offering/);
  assert.match(rendered.html, /website\.offer\.apply">Apply</);
  assert.match(
    rendered.html,
    /https:\/\/preview\.becomuna\.invalid\/discover\/aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee/,
  );
});

void test('composition renderer serves identical preview and published readback', () => {
  const row = compositionRow('classic');
  const preview = projectRenderedWebsite(row, []);
  assert.ok(preview);
  assert.deepEqual(projectRenderedWebsite(row, []), preview);
  const rendered = preview['renderedWebsite'] as {
    html: string;
    title: string;
    version: string;
    definitionDigest: string;
  };
  assert.equal(rendered.version, '1.26.0');
  assert.equal(rendered.title, 'Synthetic Learning Commons');
  assert.match(rendered.html, /about:srcdoc#site-page-programs/);
  assert.match(rendered.html, /Content-Security-Policy/);
  assert.doesNotMatch(rendered.html, /<script/);
  assert.notDeepEqual(
    projectRenderedWebsite(compositionRow('summit'), []),
    preview,
  );
});

void test('a form page is saved and says where it works, without a dead form', () => {
  const row = compositionRow('classic');
  const rendered = projectRenderedWebsite(
    {
      ...row,
      content: {
        website: {
          ...compositionWebsite,
          pages: [
            ...compositionWebsite.pages,
            { id: 'apply', intent: 'form', title: 'Apply' },
          ],
        },
      },
    },
    [],
  );
  const html = JSON.stringify(rendered);
  assert.match(html, /This page works on the published website/);
  assert.doesNotMatch(html, /<(?:form|input|textarea)/);
});

void test('composition renderer rejects overrides and private fields', () => {
  const row = compositionRow('classic');
  const failures = [
    { ...row, content: { ...row.content, renderedWebsite: 'untrusted' } },
    {
      ...row,
      template_contract: {
        ...row.template_contract,
        pack: buildInstalledSiteContract('summit')['pack'],
      },
    },
    {
      ...row,
      content: { website: { ...compositionWebsite, privateWip: 'secret' } },
    },
  ];
  for (const failure of failures) {
    assert.throws(
      () => projectRenderedWebsite(failure, []),
      /pinned website renderer or revision is unavailable/,
    );
  }
});
