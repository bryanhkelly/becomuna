import test from 'node:test';
import assert from 'node:assert/strict';
import { loadReferenceRegistry } from '../bundle/reference/registry.mjs';
import { renderPage, renderSiteBundle } from '../bundle/reference/render.mjs';
import { LIMITS } from '../bundle/reference/limits.mjs';

test('large collections truncate items without budget errors', () => {
  const reg = loadReferenceRegistry();
  const website = globalThis.structuredClone(
    reg.getWebsite('distributed-institution'),
  );
  const extraIds = Array.from({ length: 72 }, (_, i) => `stress-site-${i}`);
  for (const id of extraIds) {
    website.items.push({
      id,
      kind: 'resource',
      title: id,
      summary: 'Stress inventory row',
    });
  }
  const programs = website.pages.find((p) => p.id === 'programs');
  programs.items = [...programs.items, ...extraIds];

  const { html, budget } = renderPage({
    pack: reg.getPack('atlas'),
    brand: reg.getBrand('community'),
    website,
    pageId: 'programs',
    registry: reg,
  });

  assert.equal(budget.errors.length, 0);
  const cards = html.match(/<article class="wt-item/g) ?? [];
  assert.ok(cards.length <= LIMITS.maxCollectionItems);
  assert.ok(cards.length >= LIMITS.maxCollectionItems - 2);
});

test('render site bundle covers every page intent on shcu-demo', () => {
  const reg = loadReferenceRegistry();
  const bundle = renderSiteBundle({
    pack: reg.getPack('commons'),
    brand: reg.getBrand('professional'),
    website: reg.getWebsite('shcu-demo'),
    registry: reg,
  });
  const website = reg.getWebsite('shcu-demo');
  assert.equal(Object.keys(bundle.pages).length, website.pages.length);
  for (const page of website.pages) {
    assert.ok(bundle.pages[page.id]?.html?.includes('data-wt-intent='));
  }
});
