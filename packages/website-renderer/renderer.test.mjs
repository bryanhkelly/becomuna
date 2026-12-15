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
