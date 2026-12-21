import test from 'node:test';
import assert from 'node:assert/strict';
import {
  offerError,
  offerHtml,
  offerText,
} from '../bundle/reference/offer.mjs';
import { itemCollection } from '../bundle/reference/render-components.mjs';
import { loadReferenceRegistry } from '../bundle/reference/registry.mjs';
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
  const registry = loadReferenceRegistry();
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
