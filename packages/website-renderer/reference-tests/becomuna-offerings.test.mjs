import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applicationOrigin,
  bindPublicOfferings,
  priceLabel,
  PUBLIC_OFFERINGS_CONTRACT,
} from '../bundle/reference/becomuna-offerings.mjs';
import { validateWebsiteSpec } from '../bundle/reference/validate-website.mjs';

const first = '0a000000-0000-4000-8000-000000000001';
const second = '0a000000-0000-4000-8000-000000000002';
const entry = (deploymentId, overrides = {}) => ({
  deploymentId,
  title: 'Illustrative workshop',
  description: 'Synthetic description for binding tests.',
  creditEligible: false,
  startsAt: '2027-01-10T17:00:00.000Z',
  endsAt: null,
  registrationClosesAt: '2027-01-05T00:00:00.000Z',
  prices: [{ amount: '1250.500000', currency: 'USD', validTo: null }],
  action: { kind: 'purchase', path: '/discover/' + deploymentId },
  ...overrides,
});

test('contract identifies the Becomuna public operation', () => {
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
        entry(second, {
          prices: [],
          action: { kind: 'register', path: '/discover/' + second },
        }),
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
          action: {
            kind: 'purchase',
            path: 'https://evil.example/discover/' + first,
          },
        }),
        entry(first, {
          action: { kind: 'purchase', path: '/discover/' + second },
        }),
        entry(first, {
          prices: [],
          action: { kind: 'purchase', path: '/discover/' + first },
        }),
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
  assert.equal(bound.omitted, 6);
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
