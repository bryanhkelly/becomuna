import test from 'node:test';
import assert from 'node:assert/strict';
import { loadReferenceRegistry } from '../bundle/reference/registry.mjs';
import { renderPage } from '../bundle/reference/render.mjs';

const registry = loadReferenceRegistry();

function htmlFor(packId, pageId = 'search-mixed') {
  const pack = registry.getPack(packId);
  const website = registry.getWebsite('shcu-demo');
  const { html } = renderPage({
    pack,
    brand: registry.getBrand('professional'),
    website,
    pageId,
    registry,
    linkMode: 'query',
  });
  return html;
}

test('search unified vs scoped markup differs', () => {
  const unified = htmlFor('heritage');
  const scoped = htmlFor('modern');
  assert.match(unified, /wt-search--unified/);
  assert.match(scoped, /wt-search--scoped/);
  assert.match(scoped, /data-scope="site"/);
  assert.doesNotMatch(scoped, /data-wt-scope="section"/);
});

test('information faq vs resource layouts differ', () => {
  const resource = renderPage({
    pack: registry.getPack('heritage'),
    brand: registry.getBrand('professional'),
    website: registry.getWebsite('shcu-demo'),
    pageId: 'information-index',
    registry,
    linkMode: 'query',
  }).html;
  const faq = renderPage({
    pack: registry.getPack('summit'),
    brand: registry.getBrand('professional'),
    website: registry.getWebsite('shcu-demo'),
    pageId: 'information-index',
    registry,
    linkMode: 'query',
  }).html;
  assert.match(resource, /wt-information--resource/);
  assert.match(faq, /wt-information--faq/);
});

test('campaign impact vs seasonal layouts differ', () => {
  const impact = renderPage({
    pack: registry.getPack('heritage'),
    brand: registry.getBrand('professional'),
    website: registry.getWebsite('shcu-demo'),
    pageId: 'campaign-no-claims',
    registry,
    linkMode: 'query',
  }).html;
  const seasonal = renderPage({
    pack: registry.getPack('modern'),
    brand: registry.getBrand('professional'),
    website: registry.getWebsite('shcu-demo'),
    pageId: 'campaign-no-claims',
    registry,
    linkMode: 'query',
  }).html;
  assert.match(impact, /wt-campaign--impact/);
  assert.match(seasonal, /wt-campaign--seasonal/);
});

test('pack recommendation metadata survives sync shape', () => {
  const heritage = registry.getPack('heritage');
  assert.equal(heritage.recommendationMetadata?.purpose, 'recommendation-only');
  assert.ok((heritage.recommendationMetadata?.priorities ?? []).length > 0);
});
