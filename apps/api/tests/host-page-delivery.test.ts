import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createHostPageDelivery,
  type PageAbilities,
  type HostRenderInput,
  type HostPageSource,
} from '../src/modules/launch/host-page-delivery.js';

const publicationId = '00000000-0000-4000-8000-000000000001';
const token = 'private-preview-token-not-in-page-links';
const hostname = 'school--campus';
const origin = 'https://public.example';
const snapshot = {
  template_contract: {},
  brand_tokens: {},
  content: {},
  media: [],
};
const definition = {
  pack: {},
  brand: {},
  website: {
    id: 'site',
    pages: [
      { id: 'home', intent: 'home', title: 'Home' },
      {
        id: 'inquire',
        intent: 'form',
        title: 'Contact',
        inquiryFormId: publicationId,
      },
      { id: 'schedule', intent: 'schedule', title: 'Schedule' },
      {
        id: 'catalog',
        intent: 'collection',
        title: 'Catalog',
        offerings: 'open-registration',
      },
      { id: 'search', intent: 'search', title: 'Search' },
    ],
    items: [],
  },
};
const event = {
  event_id: publicationId,
  title: 'Open session',
  description: null,
  event_state: 'scheduled',
  purpose: 'community',
  site_name: null,
  starts_at: new Date('2027-01-01T10:00:00Z'),
  ends_at: new Date('2027-01-01T11:00:00Z'),
  timezone: 'UTC',
};
function setup(abilities?: PageAbilities) {
  const requests: HostRenderInput[] = [];
  let reads = 0;
  let issued = 0;
  let active = true;
  const source: HostPageSource = {
    snapshot,
    visibility: 'published',
    publicationId,
    events: [event],
    offerings: { appOrigin: origin, response: { items: [] } },
  };
  const delivery = createHostPageDelivery({
    resolveMedia: () => Promise.resolve(snapshot.media),
    resolvePublic: (address) => {
      assert.equal(address, hostname);
      reads++;
      if (!active) throw Error('withdrawn');
      return Promise.resolve(source);
    },
    resolvePreview: (grant) => {
      assert.equal(grant, token);
      return Promise.resolve({
        visibility: 'preview' as const,
        expiresAt: new Date(Date.now() + 60_000),
        snapshot,
        events: [],
      });
    },
    bindSnapshot: (value) => {
      assert.equal(value, snapshot);
      return definition;
    },
    bindOfferings: () => [
      {
        id: 'offering-' + publicationId,
        kind: 'course',
        title: 'Available offering',
      },
    ],
    ...(abilities ? { pageAbilities: () => abilities } : {}),
    render: (input) => {
      requests.push(input);
      return { html: '<!DOCTYPE html>' };
    },
    inquiry: {
      issue: (address, publication, formId) => {
        assert.equal(address, hostname);
        assert.equal(publication, publicationId);
        assert.equal(formId, publicationId);
        issued++;
        return Promise.resolve({
          action: '/public/websites/' + address + '/inquiries',
          submissionToken: 'a'.repeat(48),
          consentText: 'Consent',
        });
      },
    },
  });
  return {
    delivery,
    requests,
    reads: () => reads,
    issued: () => issued,
    withdraw: () => {
      active = false;
    },
  };
}

void test('host delivery resolves before every render and does not cache authorization', async () => {
  const { delivery, requests, reads, withdraw } = setup();
  const result = await delivery.publicPage(hostname, 'home', origin);
  assert.equal(result.headers['Cache-Control'], 'no-store');
  assert.match(result.headers['Content-Security-Policy'], /default-src 'none'/);
  await delivery.publicPage(hostname, 'home', origin);
  assert.equal(reads(), 2);
  assert.equal(requests[0]?.pageBase, '/public/websites/school--campus/pages');
  withdraw();
  await assert.rejects(
    delivery.publicPage(hostname, 'home', origin),
    /withdrawn/,
  );
  assert.equal(requests.length, 2);
  await assert.rejects(
    delivery.publicPage('bad/../host', 'home', origin),
    /unavailable/,
  );
});

void test('host inquiry and preview cannot share live tokens, URLs or canonical identity', async () => {
  const { delivery, requests, issued } = setup();
  await delivery.publicPage(hostname, 'inquire', origin);
  assert.equal(issued(), 1);
  assert.equal(requests[0]?.hostBindings?.inquiries?.[0]?.pageId, 'inquire');
  const preview = await delivery.previewPage(token, 'inquire');
  assert.equal(issued(), 1);
  assert.equal(preview.headers['X-Robots-Tag'], 'noindex, nofollow');
  assert.equal(requests[1]?.visibility, 'preview');
  assert.equal(requests[1]?.hostOrigin, undefined);
  assert.equal(requests[1]?.hostBindings, undefined);
  assert.ok(!JSON.stringify(requests[1]).includes(token));
});

void test('host schedule, search and offering details use current delivery data without changing the snapshot', async () => {
  const { delivery, requests } = setup();
  await delivery.publicPage(hostname, 'schedule', origin);
  assert.equal(
    requests[0]?.hostBindings?.schedules?.[0]?.sessions[0]?.start,
    '2027-01-01T10:00:00Z',
  );
  await delivery.publicPage(hostname, 'search', origin, 'community');
  assert.equal(requests[1]?.searchQuery, 'community');
  assert.equal(requests[1]?.hostBindings?.schedules, undefined);
  await delivery.publicPage(hostname, 'offering-' + publicationId, origin);
  assert.equal(
    requests[2]?.website.pages.at(-1)?.id,
    'offering-' + publicationId,
  );
  assert.equal(
    requests[2]?.website.pages.find((page) => page.id === 'catalog')
      ?.items?.[0],
    'offering-' + publicationId,
  );
  assert.equal(requests[2]?.website.pages.at(-1)?.footerNavigation, false);
  assert.equal(definition.website.pages.length, 5);
  assert.deepEqual(definition.website.items, []);
});

void test('a page gets what its parts need when the renderer reads them', async () => {
  const { delivery, requests, issued } = setup({
    search: true,
    inquiry: true,
    schedule: true,
  });
  await delivery.publicPage(hostname, 'inquire', origin, 'community');
  assert.equal(issued(), 1);
  assert.equal(requests[0]?.searchQuery, 'community');
  assert.equal(requests[0]?.hostBindings?.schedules?.[0]?.pageId, 'inquire');
  assert.equal(requests[0]?.hostBindings?.inquiries?.[0]?.pageId, 'inquire');
});

void test('host search enforces the renderer query boundary before rendering', async () => {
  const { delivery, requests } = setup();
  await delivery.publicPage(hostname, 'search', origin, 'x'.repeat(160));
  assert.equal(requests[0]?.searchQuery?.length, 160);
  await assert.rejects(
    delivery.publicPage(hostname, 'search', origin, 'x'.repeat(161)),
    /unavailable/,
  );
  assert.equal(requests.length, 1);
});
