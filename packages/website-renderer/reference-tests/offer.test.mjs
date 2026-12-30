import test from 'node:test';
import assert from 'node:assert/strict';
import { URL, fileURLToPath } from 'node:url';
import {
  offerError,
  offerHtml,
  offerText,
} from '../bundle/reference/offer.mjs';
import { itemCollection } from '../bundle/reference/render-components.mjs';
import { loadReferenceRegistry } from '../bundle/reference/registry.mjs';
import { renderPage } from '../bundle/reference/render.mjs';
import { validateWebsiteSpec } from '../bundle/reference/validate-website.mjs';

const offer = {
  facts: [
    { label: 'Price', value: 'USD 49.00' },
    { label: 'Starts', value: 'Jan 10, 2027' },
  ],
  action: {
    kind: 'purchase',
    href: 'https://app.example.test/discover/0a000000-0000-4000-8000-000000000001',
  },
};
const item = {
  id: 'workshop',
  kind: 'program',
  title: 'Workshop <one>',
  summary: 'Short summary.',
  offer,
};

test('offer renders facts and one top-level action with an accessible name', () => {
  const html = offerHtml(item);
  assert.match(
    html,
    /<dl class="wt-offer"><div><dt>Price<\/dt><dd>USD 49\.00<\/dd><\/div>/,
  );
  assert.match(
    html,
    /<a class="wt-btn wt-offer__action" href="https:\/\/app\.example\.test\/discover\/0a000000-0000-4000-8000-000000000001" target="_top" rel="noopener noreferrer" data-activity-action="website.offer.purchase">Buy<span class="wt-sr"> Workshop &lt;one&gt;<\/span><\/a>/,
  );
  assert.equal(offerText(item), 'USD 49.00 Jan 10, 2027');
  assert.match(
    offerHtml({
      ...item,
      offer: { action: { kind: 'register', href: offer.action.href } },
    }),
    /^<p class="wt-offer__actions">.*>Register</,
  );
});

test('invalid offers are rejected and never rendered', () => {
  const bad = [
    null,
    { ...offer, extra: true },
    {
      ...offer,
      action: { kind: 'purchase', href: 'http://app.example.test/x' },
    },
    { ...offer, action: { kind: 'purchase', href: 'javascript:alert(1)' } },
    {
      ...offer,
      action: { kind: 'purchase', href: 'https://u:p@app.example.test/x' },
    },
    { ...offer, action: { kind: 'donate', href: offer.action.href } },
    {
      ...offer,
      facts: Array.from({ length: 5 }, () => ({ label: 'A', value: 'B' })),
    },
    { ...offer, facts: [{ label: '', value: 'B' }] },
    { ...offer, facts: [{ label: 'A', value: 'x'.repeat(81) }] },
  ];
  for (const value of bad) {
    assert.ok(offerError(value), JSON.stringify(value));
    assert.equal(offerHtml({ ...item, offer: value }), '');
  }
  const website = {
    format: 'test',
    id: 'site',
    items: [{ ...item, offer: bad[2] }],
    pages: [
      {
        id: 'home',
        intent: 'collection',
        title: 'Programs',
        items: ['workshop'],
      },
    ],
    nav: [{ id: 'home' }],
  };
  assert.ok(
    validateWebsiteSpec(website).errors.some((error) =>
      error.startsWith('Invalid offer action'),
    ),
  );
});

test('every collection variant presents the offer inside the card', () => {
  const registry = loadReferenceRegistry(
    fileURLToPath(new URL('../bundle/', import.meta.url)),
  );
  const pack = registry
    .listPacks()
    .find((candidate) => !candidate.acceptanceOnly);
  const website = {
    items: [item, { id: 'plain', kind: 'class', title: 'Plain' }],
    pages: [
      {
        id: 'home',
        intent: 'collection',
        title: 'Programs',
        items: ['workshop', 'plain'],
      },
    ],
  };
  const variants = [
    'default',
    'cinematic',
    'compact',
    'editorial',
    'editorial-related',
    'faceted',
    'featured',
    'grid',
    'grouped',
    'index',
    'list',
    'rows',
    'tiles',
    'destinations',
  ];
  for (const variant of variants) {
    const html = itemCollection(
      variant,
      {},
      { pack, website, page: website.pages[0], pageHref: () => null },
    );
    if (variant === 'editorial-related') {
      assert.equal(
        html.match(/class="wt-btn wt-offer__action"/g)?.length ?? 0,
        0,
        variant,
      );
      assert.ok(html.includes('Plain'), variant);
      continue;
    }
    assert.equal(
      html.match(/class="wt-btn wt-offer__action"/g)?.length,
      1,
      variant,
    );
    assert.equal(
      html.match(/data-activity-action="website.offer.purchase"/g)?.length,
      1,
      variant,
    );
    assert.ok(
      html.indexOf('wt-offer__action') > html.indexOf('Workshop &lt;one&gt;'),
      variant,
    );
  }
});

test('an editorial collection keeps the spotlighted offering actionable', () => {
  const registry = loadReferenceRegistry(
    fileURLToPath(new URL('../bundle/', import.meta.url)),
  );
  const brand = registry.listBrands()[0];
  const website = {
    format: 'website-templates-website/v1',
    id: 'offer-spotlight',
    version: '1.0.0',
    name: 'Offer Spotlight',
    notice: 'Offerings are confirmed each term.',
    items: [
      item,
      {
        id: 'plain',
        kind: 'program',
        title: 'Plain program',
        summary: 'No offer.',
      },
    ],
    pages: [
      { id: 'home', intent: 'home', title: 'Home' },
      {
        id: 'programs',
        intent: 'collection',
        title: 'Programs',
        items: ['workshop', 'plain'],
        offerings: 'open-registration',
      },
    ],
    nav: [{ id: 'home' }, { id: 'programs' }],
  };
  for (const packId of ['campus', 'folio', 'heritage']) {
    const { html, compositionId } = renderPage({
      pack: registry.getPack(packId),
      brand,
      website,
      pageId: 'programs',
      registry,
    });
    assert.equal(compositionId, 'collection-editorial', packId);
    assert.equal(
      html.match(/class="wt-btn wt-offer__action"/g)?.length,
      1,
      packId,
    );
    assert.ok(html.includes('wt-spotlight'), packId);
    assert.ok(
      html.indexOf('wt-offer__action') < html.indexOf('Plain program'),
      packId,
    );
    assert.ok(!html.includes('Programs are being planned'), packId);
  }
  const onlyOffer = {
    ...website,
    items: [item],
    pages: website.pages.map((page) =>
      page.id === 'programs' ? { ...page, items: ['workshop'] } : page,
    ),
  };
  const single = renderPage({
    pack: registry.getPack('heritage'),
    brand,
    website: onlyOffer,
    pageId: 'programs',
    registry,
  }).html;
  assert.equal(single.match(/class="wt-btn wt-offer__action"/g)?.length, 1);
  assert.ok(!single.includes('Programs are being planned'));
  assert.ok(!single.includes('No items listed'));
});

test('a class detail page presents its governed offer once in every detail composition', () => {
  const registry = loadReferenceRegistry(
    fileURLToPath(new URL('../bundle/', import.meta.url)),
  );
  const brand = registry.listBrands()[0];
  const website = (primary) => ({
    format: 'website-templates-website/v1',
    id: 'offer-detail',
    version: '1.0.0',
    name: 'Offer Detail',
    notice: 'Offerings are confirmed each term.',
    items: [
      primary,
      {
        id: 'plain',
        kind: 'program',
        title: 'Plain program',
        summary: 'No offer.',
      },
    ],
    pages: [
      { id: 'home', intent: 'home', title: 'Home' },
      { id: 'class', intent: 'detail', title: 'Workshop', items: ['workshop'] },
      { id: 'contact', intent: 'contact', title: 'Contact' },
    ],
    nav: [{ id: 'home' }, { id: 'class' }, { id: 'contact' }],
  });
  const unavailable = { ...item };
  delete unavailable.offer;
  const register = {
    ...item,
    offer: { action: { kind: 'register', href: offer.action.href } },
  };
  const compositions = new Set();
  const count = (html) =>
    html.match(/class="wt-btn wt-offer__action"/g)?.length ?? 0;
  for (const pack of registry
    .listPacks()
    .filter((candidate) => !candidate.acceptanceOnly)) {
    const render = (primary) =>
      renderPage({
        pack,
        brand,
        website: website(primary),
        pageId: 'class',
        registry,
      });
    const paid = render(item);
    compositions.add(paid.compositionId);
    assert.equal(count(paid.html), 1, pack.id);
    assert.ok(paid.html.includes('USD 49.00'), pack.id);
    assert.ok(
      paid.html.includes('data-activity-action="website.offer.purchase"'),
      pack.id,
    );
    const free = render(register).html;
    assert.equal(count(free), 1, pack.id);
    assert.ok(
      free.includes('data-activity-action="website.offer.register"'),
      pack.id,
    );
    // Closed, full, expired or unauthorized offerings arrive without an offer: no action and no facts.
    const none = render(unavailable).html;
    assert.equal(count(none), 0, pack.id);
    assert.ok(!none.includes('<dl class="wt-offer">'), pack.id);
  }
  assert.deepEqual([...compositions].sort(), [
    'detail-editorial',
    'detail-immersive',
    'detail-product',
    'detail-split',
    'detail-structured',
  ]);
});
