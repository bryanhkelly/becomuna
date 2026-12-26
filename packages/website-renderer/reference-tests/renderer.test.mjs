import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  loadReferenceRegistry,
  discoverMatrix,
} from '../bundle/reference/registry.mjs';
import { renderPage } from '../bundle/reference/render.mjs';

test('registry discovers product packs and canonical fixtures', () => {
  const reg = loadReferenceRegistry();
  assert.ok(reg.listPacks().some((p) => !p.acceptanceOnly));
  assert.ok(reg.getPack('acceptance-lab').acceptanceOnly);
  assert.ok(reg.listWebsites().length >= 4);
  assert.ok(reg.listBrands().length >= 4);
  assert.ok(reg.listCompositions().length >= 50);
});

test('declarative composition files drive rendering when registry provided', () => {
  const reg = loadReferenceRegistry();
  const stored = reg.getComposition('home-modern');
  assert.ok(stored.regions?.length > 0);
  const pack = reg.getPack('modern');
  const { compositionId } = renderPage({
    pack,
    brand: reg.getBrand('contemporary'),
    website: reg.getWebsite('shcu-demo'),
    pageId: 'home',
    registry: reg,
  });
  assert.equal(compositionId, 'home-modern');
});

test('shcu-demo includes supplemental intent pages after sync', () => {
  const reg = loadReferenceRegistry();
  const site = reg.getWebsite('shcu-demo');
  const intents = new Set(site.pages.map((p) => p.intent));
  for (const intent of [
    'schedule',
    'search',
    'comparison',
    'multimedia',
    'information',
    'campaign',
  ]) {
    assert.ok(intents.has(intent), 'missing ' + intent);
  }
});

test('every pack pattern resolves to stored declarative composition data', () => {
  const reg = loadReferenceRegistry();
  for (const pack of reg.listPacks()) {
    for (const compositionId of Object.values(pack.patterns)) {
      assert.ok(
        reg.getComposition(compositionId).regions?.length > 0,
        pack.id + ' ' + compositionId,
      );
    }
  }
});

test('home heroes differ by template variant', () => {
  const reg = loadReferenceRegistry();
  const website = reg.getWebsite('shcu-demo');
  const brand = reg.getBrand('community');
  const modern = renderPage({
    pack: reg.getPack('modern'),
    brand,
    website,
    pageId: 'home',
    registry: reg,
  }).html;
  const folio = renderPage({
    pack: reg.getPack('folio'),
    brand,
    website,
    pageId: 'home',
    registry: reg,
  }).html;
  assert.match(modern, /wt-hero__workspace/);
  assert.match(folio, /wt-hero__folio-title/);
  assert.notEqual(modern, folio);
});

test('brand typography overrides pack font variables', () => {
  const reg = loadReferenceRegistry();
  const website = reg.getWebsite('shcu-demo');
  const pack = reg.getPack('modern');
  const editorial = renderPage({
    pack,
    brand: reg.getBrand('editorial'),
    website,
    pageId: 'home',
    registry: reg,
  }).html;
  assert.match(editorial, /--wt-brand-typography:editorial-serif/);
  assert.match(editorial, /--wt-font-display:"IBM Plex Sans"/);
  assert.match(editorial, /--wt-font-body:"Inter"/);
});

test('comparison matrix and cards differ', () => {
  const reg = loadReferenceRegistry();
  const website = reg.getWebsite('shcu-demo');
  const brand = reg.getBrand('community');
  const cards = renderPage({
    pack: reg.getPack('heritage'),
    brand,
    website,
    pageId: 'comparison-two',
    registry: reg,
  }).html;
  const matrix = renderPage({
    pack: reg.getPack('classic'),
    brand,
    website,
    pageId: 'comparison-two',
    registry: reg,
  }).html;
  assert.match(cards, /wt-comparison--cards/);
  assert.match(matrix, /wt-comparison--matrix/);
});

test('contact and form variants differ', () => {
  const reg = loadReferenceRegistry();
  const website = reg.getWebsite('shcu-demo');
  const brand = reg.getBrand('professional');
  const split = renderPage({
    pack: reg.getPack('heritage'),
    brand,
    website,
    pageId: 'contact',
    registry: reg,
  }).html;
  const location = renderPage({
    pack: reg.getPack('summit'),
    brand,
    website,
    pageId: 'contact',
    registry: reg,
  }).html;
  assert.match(split, /wt-contact--split/);
  assert.match(location, /wt-contact--location/);
});

test('editorial variants produce different article markup', () => {
  const reg = loadReferenceRegistry();
  const website = reg.getWebsite('shcu-demo');
  const brand = reg.getBrand('editorial');
  const campus = renderPage({
    pack: reg.getPack('campus'),
    brand,
    website,
    pageId: 'story',
    registry: reg,
  }).html;
  const folio = renderPage({
    pack: reg.getPack('folio'),
    brand,
    website,
    pageId: 'story',
    registry: reg,
  }).html;
  assert.match(campus, /wt-article--magazine|editorial-magazine/);
  assert.match(folio, /wt-article--longform/);
});

test('detail layouts differ by composition variant', () => {
  const reg = loadReferenceRegistry();
  const website = reg.getWebsite('shcu-demo');
  const brand = reg.getBrand('community');
  const pack = reg.getPack('summit');
  website.pages.find((p) => p.id === 'class-one');
  const immersive = renderPage({
    pack,
    brand,
    website,
    pageId: 'class-one',
    registry: reg,
  }).html;
  const focus = renderPage({
    pack: reg.getPack('focus'),
    brand,
    website,
    pageId: 'class-one',
    registry: reg,
  }).html;
  assert.match(immersive, /wt-detail--immersive/);
  assert.match(focus, /wt-detail--product/);
});

test('heritage home renders accessible document shell', () => {
  const reg = loadReferenceRegistry();
  const pack = reg.getPack('heritage');
  const brand = reg.getBrand('community');
  const website = reg.getWebsite('shcu-demo');
  const { html, compositionId, budget } = renderPage({
    pack,
    brand,
    website,
    pageId: 'home',
    viewport: 1280,
  });
  assert.equal(compositionId, 'home-heritage');
  assert.equal(budget.errors.length, 0);
  assert.match(html, /<html lang="en">/);
  assert.match(html, /id="hero-title"/);
  assert.match(html, /wt-pack-heritage/);
});

test('discovery matrix has only compatible rows', () => {
  const reg = loadReferenceRegistry();
  const rows = discoverMatrix(reg);
  assert.ok(rows.length > 200);
  assert.ok(rows.every((r) => r.compatible));
});

test('acceptance-lab pack resolves composition-ref snippet from data', () => {
  const reg = loadReferenceRegistry();
  const pack = reg.getPack('acceptance-lab');
  assert.equal(pack.patterns.home, 'home-acceptance-probe');
  const { html, compositionId } = renderPage({
    pack,
    brand: reg.getBrand('contemporary'),
    website: reg.getWebsite('shcu-demo'),
    pageId: 'home',
    registry: reg,
  });
  assert.equal(compositionId, 'home-acceptance-probe');
  assert.match(html, /wt-link-rail/);
});

test('twelfth pack extension renders without renderer changes', () => {
  const reg = loadReferenceRegistry();
  const base = reg.getPack('folio');
  const pack = {
    ...base,
    id: 'acceptance-twelfth',
    displayName: 'Acceptance Twelfth',
    patterns: { ...base.patterns, home: 'home-atlas' },
  };
  const { compositionId } = renderPage({
    pack,
    brand: reg.getBrand('collegiate'),
    website: reg.getWebsite('shcu-demo'),
    pageId: 'home',
  });
  assert.equal(compositionId, 'home-atlas');
});

test('public page and shared navigation expose semantic activity metadata across discovered packs', () => {
  const reg = loadReferenceRegistry();
  const website = reg.getWebsite('shcu-demo');
  const brand = reg.getBrand('community');
  for (const pack of reg.listPacks().filter((p) => !p.acceptanceOnly)) {
    const { html } = renderPage({
      pack,
      brand,
      website,
      pageId: 'home',
      registry: reg,
    });
    assert.match(html, /data-activity-page="home"/);
    assert.match(
      html,
      /data-activity-action="website.navigation.home" data-activity-target="home"/,
    );
    assert.match(
      html,
      /data-activity-action="website.navigation.select" data-activity-target="/,
    );
  }
});
