import assert from 'node:assert/strict';
import test from 'node:test';
import {
  domainFacts,
  normalizePublicHostname,
  websiteAddressFact,
  publicOfferingDestination,
  renderedSiteEmbedsOfferings,
  siteOwnDomain,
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
  // The site's default address is the one to share when it has one.
  assert.deepEqual(
    websiteAddressFact(
      {
        state: 'live',
        address: 'harbor--new-hall',
        siteAddress: 'harbor.example.com',
      },
      origin,
    ),
    { text: 'https://harbor.example.com', href: 'https://harbor.example.com' },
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

void test('only a host that is not the application opens as a site domain', () => {
  const app = 'https://app.example.com';
  assert.equal(siteOwnDomain('www.school.org', app), 'www.school.org');
  for (const host of [
    'app.example.com',
    'localhost',
    '127.0.0.1',
    'becomuna.owner.workers.dev',
  ]) {
    assert.equal(siteOwnDomain(host, app), null, host);
  }
  // A build that does not know its own origin never guesses.
  assert.equal(siteOwnDomain('www.school.org', undefined), null);
});

void test('a default address reads as connected without a domain provider', () => {
  const [fact] = domainFacts(
    { hostname: 'harbor.example.com', state: 'active' },
    null,
  );
  assert.equal(fact?.value, 'Connected. It opens your published website');
});

void test('a waiting domain shows its DNS record and a connected one does not', () => {
  const target = 'sites.example.com';
  const at = (state: string, connection?: string) =>
    domainFacts(
      {
        hostname: 'www.school.org',
        state,
        ...(connection ? { connection } : {}),
      },
      target,
    );
  assert.deepEqual(
    at('pending').map((fact) => fact.value),
    [
      'Waiting for the DNS record. Request it again to check',
      'CNAME',
      'www.school.org',
      target,
    ],
  );
  assert.match(at('pending', 'unconfirmed')[0]?.value ?? '', /Could not check/);
  assert.deepEqual(at('active'), [
    {
      label: 'www.school.org',
      value: 'Connected. It opens your published website',
    },
  ]);
  assert.match(at('verified')[0]?.value ?? '', /launch approval/);
  const off = domainFacts(
    { hostname: 'www.school.org', state: 'pending' },
    null,
  );
  assert.equal(off.length, 1);
});
