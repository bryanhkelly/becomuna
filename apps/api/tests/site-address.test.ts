import assert from 'node:assert/strict';
import test from 'node:test';
import { loadConfig } from '../src/config.js';
import {
  isSiteAddress,
  siteAddressCandidates,
} from '../src/modules/launch/site-address.js';

const addresses = (
  organizationSlug: string | null,
  siteSlug: string | null = 'main',
  appOrigin?: string,
) =>
  siteAddressCandidates(
    'platform.test',
    { organizationSlug, siteSlug },
    appOrigin,
  );

void test('a site prefers its organization name, then both names', () => {
  assert.deepEqual(addresses('harbor'), [
    'harbor.platform.test',
    'harbor--main.platform.test',
  ]);
  assert.deepEqual(addresses('harbor', null), ['harbor.platform.test']);
});

void test('an organization without a claimed name has no default address', () => {
  assert.deepEqual(addresses(null), []);
});

void test('platform names are never given to a site', () => {
  for (const name of ['www', 'dev', 'sites', 'autodiscover', 'sip']) {
    assert.deepEqual(addresses(name), [name + '--main.platform.test'], name);
  }
  assert.deepEqual(addresses('learn', 'main', 'https://learn.platform.test'), [
    'learn--main.platform.test',
  ]);
});

void test('names that are not valid DNS labels are left out', () => {
  assert.deepEqual(addresses('a'.repeat(64)), []);
  assert.deepEqual(addresses('a'.repeat(60)), [
    'a'.repeat(60) + '.platform.test',
  ]);
  assert.deepEqual(addresses('xn'), ['xn.platform.test']);
});

void test('only names under the configured domain are site addresses', () => {
  assert.equal(isSiteAddress('harbor.platform.test', 'platform.test'), true);
  assert.equal(isSiteAddress('platform.test', 'platform.test'), false);
  assert.equal(isSiteAddress('notplatform.test', 'platform.test'), false);
  assert.equal(isSiteAddress('harbor.platform.test', undefined), false);
});

void test('the site address domain is a bare domain name or unset', () => {
  const load = (value: string) =>
    loadConfig({ NODE_ENV: 'test', SITE_ADDRESS_DOMAIN: value })
      .SITE_ADDRESS_DOMAIN;
  assert.equal(load('platform.test'), 'platform.test');
  assert.equal(load(''), undefined);
  for (const value of ['https://platform.test', 'platform', 'Platform.test']) {
    assert.throws(() => load(value), value);
  }
});
