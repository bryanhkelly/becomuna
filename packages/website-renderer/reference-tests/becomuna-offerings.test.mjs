import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applicationOrigin,
  bindPublicOfferings,
  priceLabel,
  PUBLIC_OFFERINGS_CONTRACT,
} from '../bundle/reference/becomuna-offerings.mjs';
import { validateWebsiteSpec } from '../bundle/reference/validate-website.mjs';
import { loadReferenceRegistry } from '../bundle/reference/registry.mjs';
import { itemCollection } from '../bundle/reference/render-components.mjs';
import { validateActivityMarkup } from '../bundle/reference/validate-activity-markup.mjs';

const first = '0a000000-0000-4000-8000-000000000001';
const second = '0a000000-0000-4000-8000-000000000002';
const way = (step, overrides = {}) => ({
  policy: 'open',
  step,
  label: 'Shown by Becomuna',
  opensAt: null,
  closesAt: null,
  ...overrides,
});
const entry = (deploymentId, overrides = {}) => ({
  deploymentId,
  title: 'Illustrative workshop',
  description: 'Synthetic description for binding tests.',
  creditEligible: false,
  startsAt: '2027-01-10T17:00:00.000Z',
  endsAt: null,
  registrationClosesAt: '2027-01-05T00:00:00.000Z',
  prices: [{ amount: '1250.500000', currency: 'USD', validTo: null }],
  action: { path: '/discover/' + deploymentId },
  entry: way('purchase'),
  ...overrides,
});

test('contract identifies the Becomuna public operation', () => {
  assert.equal(PUBLIC_OFFERINGS_CONTRACT.version, 2);
  assert.equal(
    PUBLIC_OFFERINGS_CONTRACT.operationId,
    'listPublicWebsiteOfferings',
  );
  assert.equal(
    PUBLIC_OFFERINGS_CONTRACT.path,
    '/api/v1/public/websites/{hostname}/offerings',
  );
});

test('offerings bind to reference items carrying governed offers', () => {
  const bound = bindPublicOfferings(
    {
      items: [
        entry(first, { creditEligible: true }),
        entry(second, { prices: [], entry: way('register') }),
      ],
    },
    { appOrigin: 'https://app.example.test', timeZone: 'America/Los_Angeles' },
  );
  assert.deepEqual(
    bound.items.map((item) => item.id),
    ['offering-' + first, 'offering-' + second],
  );
  assert.equal(bound.items[0].kind, 'program');
  assert.deepEqual(bound.items[0].offer, {
    facts: [
      { label: 'Price', value: 'USD 1,250.50' },
      { label: 'Starts', value: 'Jan 10, 2027' },
      { label: 'Registration closes', value: 'Jan 4, 2027' },
      { label: 'Credit', value: 'Credit eligible' },
    ],
    action: {
      kind: 'purchase',
      href: 'https://app.example.test/discover/' + first,
    },
  });
  assert.equal(bound.items[1].offer.action.kind, 'register');
  assert.equal(bound.omitted, 0);
  const website = {
    format: 'test',
    id: 'bound',
    items: bound.items,
    pages: [
      {
        id: 'home',
        intent: 'collection',
        title: 'Programs',
        items: bound.items.map((item) => item.id),
      },
    ],
    nav: [{ id: 'home' }],
  };
  assert.deepEqual(validateWebsiteSpec(website).errors, []);
  assert.throws(() =>
    bindPublicOfferings(
      { items: [] },
      { appOrigin: 'https://app.example.test', timeZone: 'Not/AZone' },
    ),
  );
});

test('malformed or ungoverned entries are omitted, never repaired', () => {
  const bound = bindPublicOfferings(
    {
      items: [
        entry(first, {
          action: { path: 'https://evil.example/discover/' + first },
        }),
        entry(first, { action: { path: '/discover/' + second } }),
        entry(first, { prices: [] }),
        entry(first, { entry: undefined }),
        entry(first, {
          entry: way('needs_invitation', { policy: 'invitation' }),
        }),
        entry(first, { entry: way('donate') }),
        entry(first, { entry: way('toString') }),
        entry(first, { entry: way('wait_until_open', { opensAt: 'soon' }) }),
        entry(first, {
          prices: [{ amount: '1e3', currency: 'USD', validTo: null }],
        }),
        entry('not-a-uuid'),
        entry(second),
        entry(second),
      ],
    },
    { appOrigin: 'https://app.example.test' },
  );
  assert.deepEqual(
    bound.items.map((item) => item.id),
    ['offering-' + second],
  );
  assert.equal(bound.omitted, 11);
});

test('application origin must be a bare HTTPS origin', () => {
  assert.equal(
    applicationOrigin('https://app.example.test'),
    'https://app.example.test',
  );
  for (const bad of [
    'http://app.example.test',
    'https://user:pw@app.example.test',
    'https://app.example.test/path',
    'https://app.example.test/?q=1',
    'javascript:alert(1)',
    'app.example.test',
  ]) {
    assert.throws(() => applicationOrigin(bad), bad);
  }
  assert.throws(() =>
    bindPublicOfferings(
      { items: {} },
      { appOrigin: 'https://app.example.test' },
    ),
  );
});

test('prices display exactly', () => {
  assert.equal(priceLabel('0.000000', 'USD'), 'Free');
  assert.equal(priceLabel('49', 'CAD'), 'CAD 49.00');
  assert.equal(priceLabel('0.125', 'EUR'), 'EUR 0.125');
  assert.equal(priceLabel('12', 'usd'), undefined);
});

test('limit caps items within the contract maximum', () => {
  const items = Array.from({ length: 3 }, (_, i) =>
    entry(`0a000000-0000-4000-8000-00000000001${i}`),
  );
  const bound = bindPublicOfferings(
    { items },
    { appOrigin: 'https://app.example.test', limit: 2 },
  );
  assert.equal(bound.items.length, 2);
  assert.equal(bound.omitted, 1);
});

test('bound paid and free offerings share classified, top-level actions across product packs', () => {
  const bound = bindPublicOfferings(
    {
      items: [
        entry(first),
        entry(second, { prices: [], entry: way('register') }),
      ],
    },
    { appOrigin: 'https://app.example.test' },
  );
  const page = {
    id: 'home',
    intent: 'collection',
    title: 'Programs',
    items: bound.items.map((item) => item.id),
  };
  const website = { items: bound.items, pages: [page] };
  const registry = loadReferenceRegistry();
  for (const pack of registry
    .listPacks()
    .filter((pack) => !pack.acceptanceOnly)) {
    const html = itemCollection(
      'default',
      {},
      { pack, website, page, pageHref: () => null },
    );
    for (const kind of ['purchase', 'register']) {
      assert.equal(
        html.match(
          new RegExp('data-activity-action="website.offer.' + kind + '"', 'g'),
        )?.length,
        1,
        pack.id,
      );
    }
    assert.equal(html.match(/target="_top"/g)?.length, 2, pack.id);
    assert.doesNotMatch(html, /data-activity-target=/);
    assert.deepEqual(
      validateActivityMarkup(
        '<body data-activity-page="home">' + html + '</body>',
        { pageId: 'home', pageIds: ['home'] },
      ).errors,
      [],
      pack.id,
    );
  }
});

test('price facts compare exact amounts independently of API response order', () => {
  const price = (amount, currency = 'USD') => ({
    amount,
    currency,
    validTo: null,
  });
  const bind = (prices) =>
    bindPublicOfferings(
      { items: [entry(first, { prices })] },
      { appOrigin: 'https://app.example.test' },
    ).items[0].offer.facts[0].value;
  assert.equal(
    bind([price('120'), price('9.25'), price('9.250001')]),
    'From USD 9.25',
  );
  assert.equal(
    bind([
      price('999999999999999999.000002'),
      price('999999999999999999.000001'),
    ]),
    'From USD 999,999,999,999,999,999.000001',
  );
  assert.equal(bind([price('9'), price('9.0000')]), 'USD 9.00');
  assert.equal(bind([price('20'), price('0.0')]), 'Free option available');
  assert.equal(
    bind([price('20', 'USD'), price('5', 'EUR')]),
    'See pricing options by currency',
  );
  assert.equal(
    bind([price('5', 'EUR'), price('20', 'USD')]),
    'See pricing options by currency',
  );
  assert.equal(priceLabel(12, 'USD'), undefined);
});

test('each way in has its own action and wording', () => {
  const bind = (step, overrides = {}, item = {}) =>
    bindPublicOfferings(
      {
        items: [
          entry(first, {
            prices: [],
            startsAt: null,
            entry: way(step, overrides),
            ...item,
          }),
        ],
      },
      { appOrigin: 'https://app.example.test', timeZone: 'UTC' },
    ).items[0].offer;
  const opensAt = '2027-02-01T12:00:00.000Z';
  const cases = [
    ['register', {}, 'register', 'Registration closes', 'Jan 5, 2027'],
    ['join_waitlist', {}, 'waitlist', 'Registration closes', 'Jan 5, 2027'],
    [
      'apply',
      { policy: 'admission' },
      'apply',
      'Applications close',
      'Jan 5, 2027',
    ],
    ['apply', { policy: null }, 'apply', 'Applications close', 'Jan 5, 2027'],
    [
      'ask_for_place',
      { policy: 'approval' },
      'request',
      'Requests close',
      'Jan 5, 2027',
    ],
    ['closed', {}, 'details', 'Registration', 'Closed'],
    ['closed', { policy: 'admission' }, 'details', 'Applications', 'Closed'],
    [
      'wait_until_open',
      { opensAt },
      'details',
      'Registration opens',
      'Feb 1, 2027',
    ],
    [
      'wait_until_open',
      { policy: 'approval', opensAt },
      'details',
      'Requests open',
      'Feb 1, 2027',
    ],
    ['wait_until_open', {}, 'details', 'Registration', 'Not open yet'],
    ['wait_for_class', {}, 'details', 'Registration', 'Not open yet'],
  ];
  for (const [step, overrides, kind, label, value] of cases) {
    const offer = bind(step, overrides);
    assert.equal(offer.action.kind, kind, step);
    assert.deepEqual(offer.facts, [{ label, value }], step);
  }
  // A program that takes applications may also have a price.
  assert.equal(
    bind(
      'apply',
      { policy: 'admission' },
      { prices: [{ amount: '20', currency: 'USD', validTo: null }] },
    ).action.kind,
    'apply',
  );
});

test('a program nobody can enter today stays listed with a quiet details link', () => {
  const { items } = bindPublicOfferings(
    {
      items: [entry(first, { entry: way('closed') })],
    },
    { appOrigin: 'https://app.example.test' },
  );
  const page = {
    id: 'programs',
    intent: 'collection',
    title: 'Programs',
    items: items.map((item) => item.id),
  };
  const registry = loadReferenceRegistry();
  for (const pack of registry
    .listPacks()
    .filter((pack) => !pack.acceptanceOnly)) {
    const html = itemCollection(
      'default',
      {},
      { pack, website: { items, pages: [page] }, page, pageHref: () => null },
    );
    assert.match(html, /<dt>Registration<\/dt><dd>Closed<\/dd>/, pack.id);
    assert.match(
      html,
      /class="wt-btn wt-btn--ghost wt-offer__action"[^>]*data-activity-action="website\.offer\.details">See details</,
      pack.id,
    );
    assert.doesNotMatch(html, />(?:Buy|Register)</, pack.id);
    assert.deepEqual(
      validateActivityMarkup(
        '<body data-activity-page="programs">' + html + '</body>',
        { pageId: 'programs', pageIds: ['programs'] },
      ).errors,
      [],
      pack.id,
    );
  }
});
