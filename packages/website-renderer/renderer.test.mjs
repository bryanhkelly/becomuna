import { URL } from 'node:url';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { renderPage, validate } from './renderer.mjs';
const { packs, fixtures } = JSON.parse(
  readFileSync(new URL('./fixtures.json', import.meta.url), 'utf8'),
);
test('cross-pack and cross-institution deterministic rendering', () => {
  for (const fixture of fixtures) {
    for (const pack of packs) {
      const definition = { ...fixture, pack };
      assert.deepEqual(validate(definition), { unusedContent: [] });
      for (const page of fixture.website.pages)
        assert.equal(
          renderPage(definition, page.id),
          renderPage(definition, page.id),
        );
    }
    assert.notEqual(
      renderPage({ ...fixture, pack: packs[0] }, 'home'),
      renderPage({ ...fixture, pack: packs[1] }, 'home'),
    );
  }
});
test('unknown fields, unresolved refs, unsupported patterns and low contrast fail closed', () => {
  for (const mutate of [
    (d) => {
      d.privateWip = 'secret';
    },
    (d) => {
      d.website.pages[0].sections[0].ref = 'missing';
    },
    (d) => {
      d.website.pages[1].pattern = 'form';
    },
    (d) => {
      d.brand.ink = d.brand.surface;
    },
    (d) => {
      d.website.pages[1].parent = 'offerings';
    },
    (d) => {
      d.website.pages[1].slug = '/';
    },
  ]) {
    const d = JSON.parse(JSON.stringify(fixtures[0]));
    mutate(d);
    assert.throws(() => renderPage(d, 'home'));
  }
});
test('text is escaped', () => {
  const d = JSON.parse(JSON.stringify(fixtures[0]));
  d.content[0].body = '<script>alert(1)</script>';
  assert.ok(renderPage(d, 'home').includes('&lt;script&gt;'));
  assert.ok(!renderPage(d, 'home').includes('<script>'));
});

const imageReference = {
  source: 'website',
  purpose: 'hero',
  assetId: '10000000-0000-4000-8000-000000000001',
  sha256: 'a'.repeat(64),
  alt: 'Learning & working together',
};
const mediaBinding = {
  source: imageReference.source,
  purpose: imageReference.purpose,
  assetId: imageReference.assetId,
  sha256: imageReference.sha256,
  size: 120,
  contentType: 'image/png',
  url: 'https://media.example.invalid/private.png?signature=fixture&expires=60',
};
const mediaOptions = {
  mediaOrigins: ['https://media.example.invalid'],
  media: [mediaBinding],
};

function mediaFixture() {
  const definition = JSON.parse(JSON.stringify(fixtures[0]));
  definition.content[0].media = [imageReference];
  return definition;
}

test('authorized media requires exact immutable reference and renders escaped accessible image', () => {
  const html = renderPage(mediaFixture(), 'home', mediaOptions);
  assert.ok(html.includes('alt="Learning &amp; working together"'));
  assert.ok(html.includes('signature=fixture&amp;expires=60'));
  assert.ok(html.includes('referrerpolicy="no-referrer"'));
  assert.ok(!html.includes(imageReference.assetId));
  assert.ok(!html.includes(imageReference.sha256));
});

test('media rejects unresolved, ambiguous, substituted, unsafe or non-image bindings', () => {
  for (const options of [
    {},
    { ...mediaOptions, media: [mediaBinding, mediaBinding] },
    ...[
      { assetId: '10000000-0000-4000-8000-000000000002' },
      { sha256: 'b'.repeat(64) },
      { purpose: 'logo' },
      { source: 'brand' },
      { contentType: 'image/svg+xml' },
      { size: 0 },
      { url: 'javascript:alert(1)' },
      { url: 'http://media.example.invalid/private.png' },
      { url: 'https://media.example.invalid@attacker.invalid/private.png' },
      { url: 'https://user:pass@media.example.invalid/private.png' },
      { url: 'https://attacker.invalid/private.png' },
    ].map((change) => ({
      ...mediaOptions,
      media: [{ ...mediaBinding, ...change }],
    })),
  ]) {
    assert.throws(() => renderPage(mediaFixture(), 'home', options));
  }
});

test('definition cannot carry media URLs, unknown keys or malformed identifiers', () => {
  for (const change of [
    { url: 'https://attacker.invalid/image.png' },
    { purpose: 'hero\n' },
    { sha256: 'a'.repeat(64) + '\n' },
    { alt: '\0' },
    { alt: '   ' },
  ]) {
    const definition = mediaFixture();
    definition.content[0].media = [{ ...imageReference, ...change }];
    assert.throws(() => renderPage(definition, 'home', mediaOptions));
  }
});
