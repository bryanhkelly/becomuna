import assert from 'node:assert/strict';
import test from 'node:test';
import {
  normalizePublicHostname,
  websiteAddressFact,
  publicOfferingDestination,
  renderedSiteEmbedsOfferings,
} from '../src/lib/public-website.js';

void test('public website hostnames are normalized without changing authority', () => {
  assert.equal(
    normalizePublicHostname(' School.Example.org '),
    'school.example.org',
  );
});

void test('public website lookup rejects URL syntax and malformed hostnames', () => {
  for (const value of [
    'https://example.org',
    'example.org/path',
    'example.org:443',
    'user@example.org',
    'example.org?query=1',
    'example.org#fragment',
    '-site.example.org',
    'example..org',
    'localhost',
    'harbor-new-hall',
    'harbor--',
    'harbor---hall',
  ]) {
    assert.equal(normalizePublicHostname(value), null, value);
  }
});

void test('public offerings link only to their own in-app discover route', () => {
  const deploymentId = '0a000000-0000-4000-8000-000000000001';
  const offering = (path: string) => ({ deploymentId, action: { path } });
  assert.equal(
    publicOfferingDestination(offering(`/discover/${deploymentId}`)),
    `/discover/${deploymentId}`,
  );
  for (const path of [
    `https://evil.example/discover/${deploymentId}`,
    `//evil.example/discover/${deploymentId}`,
    '/discover/0a000000-0000-4000-8000-000000000002',
    `/discover/${deploymentId}/../../me`,
    `/me/purchases`,
  ]) {
    assert.equal(publicOfferingDestination(offering(path)), undefined, path);
  }
});

void test('only a server-rendered site with an offerings page embeds offerings', () => {
  assert.equal(renderedSiteEmbedsOfferings({}), false);
  assert.equal(
    renderedSiteEmbedsOfferings({ renderedWebsite: { html: '' } }),
    false,
  );
  assert.equal(
    renderedSiteEmbedsOfferings({
      renderedWebsite: { offerings: { pageIds: ['programs'], count: 0 } },
    }),
    true,
  );
});

void test('an address on Becomuna opens the public website page', () => {
  assert.equal(
    normalizePublicHostname('Harbor-School--new-hall'),
    'harbor-school--new-hall',
  );
  const origin = 'https://app.example';
  assert.deepEqual(
    websiteAddressFact({ state: 'live', address: 'harbor--new-hall' }, origin),
    {
      text: 'https://app.example/public/websites/harbor--new-hall',
      href: 'https://app.example/public/websites/harbor--new-hall',
    },
  );
  // Published first, or closed again: say what is missing, link nothing.
  assert.equal(
    websiteAddressFact(
      { state: 'awaiting_launch_approval', address: 'harbor--new-hall' },
      origin,
    )?.href,
    undefined,
  );
  assert.equal(
    websiteAddressFact(
      { state: 'not_published', address: 'harbor--new-hall' },
      origin,
    ),
    undefined,
  );
});
