import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadReferenceRegistry } from '../bundle/reference/registry.mjs';
import { renderPage } from '../bundle/reference/render.mjs';

const CORE_PAGES = ['home', 'learn', 'class-one', 'people', 'story', 'contact'];

test('all discovered product packs render core shcu-demo pages without budget errors', () => {
  const reg = loadReferenceRegistry();
  const website = reg.getWebsite('shcu-demo');
  const brand = reg.getBrand('community');
  const packs = reg.listPacks().filter((p) => !p.acceptanceOnly);
  assert.ok(packs.length > 0);
  for (const pack of packs) {
    for (const pageId of CORE_PAGES) {
      if (!website.pages.find((p) => p.id === pageId)) continue;
      const { html, budget, compositionId } = renderPage({
        pack,
        brand,
        website,
        pageId,
        registry: reg,
      });
      assert.ok(compositionId, pack.id + ' ' + pageId);
      assert.equal(budget.errors.length, 0, pack.id + ' ' + pageId);
      assert.match(html, /<main[^>]*id="main"/);
      assert.match(html, /wt-pack-/);
    }
  }
});

const FIXTURE_IDS = [
  'shcu-demo',
  'harbor',
  'cedar',
  'independent-instructor',
  'distributed-institution',
];

test('all product packs render home for every canonical fixture', () => {
  const reg = loadReferenceRegistry();
  const brand = reg.getBrand('community');
  const packs = reg.listPacks().filter((p) => !p.acceptanceOnly);
  for (const websiteId of FIXTURE_IDS) {
    const website = reg.getWebsite(websiteId);
    for (const pack of packs) {
      const { budget } = renderPage({
        pack,
        brand,
        website,
        pageId: 'home',
        registry: reg,
      });
      assert.equal(budget.errors.length, 0, `${pack.id} ${websiteId}`);
    }
  }
});

test('landing and supplemental intents render for heritage', () => {
  const reg = loadReferenceRegistry();
  const pack = reg.getPack('heritage');
  const website = reg.getWebsite('shcu-demo');
  const brand = reg.getBrand('collegiate');
  for (const pageId of [
    'landing',
    'schedule-mixed',
    'search-mixed',
    'comparison-two',
  ]) {
    assert.ok(
      website.pages.find((p) => p.id === pageId),
      pageId,
    );
    const { budget } = renderPage({
      pack,
      brand,
      website,
      pageId,
      registry: reg,
    });
    assert.equal(budget.errors.length, 0);
  }
});
