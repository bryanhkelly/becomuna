import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildVersionedBrand,
  buildVersionedWebsite,
} from '../src/lib/versioned-website-draft.js';

const site = '10000000-0000-4000-8000-000000000001';
const template = {
  kind: 'becomuna-website-pack/v1',
  pack: { patterns: ['home', 'collection'] },
};
const values = {
  identity: 'Harbor Community Learning',
  headline: 'Learn together',
  summary: 'Community education for adults.',
  about: 'A place for learning.',
  audience: 'Working adults',
  contact: 'Contact the community office.',
  programs: 'Bookkeeping\nDigital skills',
  privateSource: 'Private source evidence must not be copied.',
  actions: ['/apply'],
};

void test('versioned authoring produces only the public content and honest planned program names', () => {
  const output = buildVersionedWebsite(values, template, site);
  assert.deepEqual(Object.keys(output).sort(), ['content', 'website']);
  assert.deepEqual(output.website.navigation, ['home', 'offerings']);
  assert.equal(output.website.id, 'site-' + site);
  assert.deepEqual(output.content.at(-1)?.items, [
    { title: 'Bookkeeping', body: 'Details to be confirmed.', page: null },
    { title: 'Digital skills', body: 'Details to be confirmed.', page: null },
  ]);
  const encoded = JSON.stringify(output);
  assert.ok(!encoded.includes(values.privateSource));
  assert.ok(!encoded.includes('/apply'));
  assert.deepEqual(
    buildVersionedWebsite({ ...values, programs: '' }, template, site).website
      .navigation,
    ['home'],
  );
});

void test('versioned authoring rejects malformed text, duplicate programs and incompatible patterns', () => {
  assert.throws(() => buildVersionedWebsite(values, { code: 'legacy' }, site));
  assert.throws(() =>
    buildVersionedWebsite(
      values,
      { ...template, pack: { patterns: ['home'] } },
      site,
    ),
  );
  for (const change of [
    { identity: 'x'.repeat(161) },
    { summary: ' ' },
    { contact: 'private\0text' },
    { programs: 'One\nOne' },
  ]) {
    assert.throws(() =>
      buildVersionedWebsite({ ...values, ...change }, template, site),
    );
  }
});

void test('versioned brand tokens require explicit readable colors and supported type', () => {
  const brand = {
    primary: '#5B286D',
    surface: '#FFFFFF',
    ink: '#202020',
    font: 'serif',
  };
  assert.deepEqual(buildVersionedBrand(brand), {
    ...brand,
    primary: '#5b286d',
    surface: '#ffffff',
  });
  assert.throws(() => buildVersionedBrand({ ...brand, primary: '#ffffff' }));
  assert.throws(() => buildVersionedBrand({ ...brand, font: 'arbitrary' }));
  assert.throws(() => buildVersionedBrand({ ...brand, surface: 'red' }));
});
