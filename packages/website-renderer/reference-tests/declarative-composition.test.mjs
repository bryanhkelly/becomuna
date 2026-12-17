import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveComposition } from '../bundle/reference/resolve-composition.mjs';
import { loadReferenceRegistry } from '../bundle/reference/registry.mjs';
import { validateReferenceRegistry } from '../bundle/reference/validate-registry.mjs';
import { renderPage } from '../bundle/reference/render.mjs';

test('resolver fails closed instead of reconstructing a familiar composition ID', () => {
  const registry = { getComposition: () => undefined };
  assert.throws(
    () => resolveComposition(registry, 'home-modern'),
    /no regions/,
  );
});

test('registry resolution and default rendering use identical declarative output', () => {
  const reg = loadReferenceRegistry();
  const args = {
    pack: reg.getPack('modern'),
    brand: reg.getBrand('community'),
    website: reg.getWebsite('shcu-demo'),
    pageId: 'home',
  };
  assert.equal(
    renderPage(args).html,
    renderPage({ ...args, registry: reg }).html,
  );
});

test('portfolio validator accepts an additional product identity, not just an acceptance probe', () => {
  const reg = loadReferenceRegistry();
  const base = reg.getPack('folio');
  reg.index.packs.set('new-product', { ...base, id: 'new-product' });
  const validation = validateReferenceRegistry(reg);
  assert.equal(validation.status, 'passed', validation.errors.join('\n'));
  assert.ok(validation.counts.productPacks > 11);
});

test('all eleven owner-required identities remain present as a delivery scope check', () => {
  const reg = loadReferenceRegistry();
  for (const id of [
    'heritage',
    'community',
    'modern',
    'bright',
    'summit',
    'classic',
    'campus',
    'atlas',
    'folio',
    'focus',
    'commons',
  ]) {
    assert.equal(reg.getPack(id).id, id);
    assert.ok(!reg.getPack(id).acceptanceOnly);
  }
});

test('missing declarative composition fails even when its historical blueprint exists', () => {
  const reg = loadReferenceRegistry();
  reg.index.compositions.delete('home-modern');
  assert.equal(validateReferenceRegistry(reg).status, 'failed');
  assert.throws(
    () => resolveComposition(reg, 'home-modern'),
    /Unknown composition/,
  );
});

test('cyclic and missing-region references fail validation', () => {
  const reg = loadReferenceRegistry();
  const comp = (id, ref, region) => ({
    id,
    regions: [
      {
        id: 'body',
        components: [
          { component: 'composition-ref', ref, ...(region ? { region } : {}) },
        ],
      },
    ],
  });
  reg.index.compositions.set('cycle-a', comp('cycle-a', 'cycle-b'));
  reg.index.compositions.set('cycle-b', comp('cycle-b', 'cycle-a'));
  reg.index.compositions.set(
    'bad-region',
    comp('bad-region', 'cycle-a', 'not-present'),
  );
  const result = validateReferenceRegistry(reg);
  assert.equal(result.status, 'failed');
  assert.ok(
    result.errors.some((e) => e.includes('cyclic composition reference')),
  );
  assert.ok(
    result.errors.some((e) => e.includes('unknown region not-present')),
  );
});
