import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { projectRenderedWebsite } from '../src/modules/launch/website-rendering.js';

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
          template_contract: { kind: 'becomuna-website-pack/v2' },
        },
        [],
      ),
    /pinned website renderer or revision is unavailable/,
  );
});
