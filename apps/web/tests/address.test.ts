import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { compactResourceId } from '@becomuna/sdk';
import {
  clearAddresses,
  learnAddressNames,
  nameAddress,
  registerSiteAddress,
  toAppPath,
  toBrowserPath,
} from '../src/lib/address.js';

const a = '11111111-1111-4111-8111-111111111111';
const b = '22222222-2222-4222-8222-222222222222';
const c = '33333333-3333-4333-8333-333333333333';
const d = '44444444-4444-4444-8444-444444444444';
const [A, B, C, D] = [a, b, c, d].map(compactResourceId);

beforeEach(clearAddresses);

function roundTrip(app: string, browser: string) {
  assert.equal(toBrowserPath(app), browser);
  assert.equal(toAppPath(browser), app);
}

void test('a named record shows its name and short id, and keeps opening', () => {
  roundTrip(`/classes/${a}`, `/classes/${A}`);
  nameAddress(a, 'Algebra 1');
  nameAddress(b, 'Algebra 1');
  roundTrip(`/classes/${a}`, `/classes/algebra-1-${A}`);
  roundTrip(
    `/teaching/classes/${b}?view=grades#top`,
    `/teaching/classes/algebra-1-${B}?view=grades#top`,
  );
  // Old bookmarks and earlier names still open the same class.
  assert.equal(toAppPath(`/classes/${a}`), `/classes/${a}`);
  assert.equal(toAppPath(`/classes/old-name-${A}`), `/classes/${a}`);
});

void test('an address keeps the name it came with until the record loads', () => {
  assert.equal(toAppPath(`/classes/algebra-1-${A}`), `/classes/${a}`);
  assert.equal(toBrowserPath(`/classes/${a}`), `/classes/algebra-1-${A}`);
  nameAddress(a, 'Algebra I Honors');
  assert.equal(
    toBrowserPath(`/classes/${a}`),
    `/classes/algebra-i-honors-${A}`,
  );
});

void test('a person is never named in an address', () => {
  assert.equal(
    toAppPath(`/organizations/${A}/people/jordan-lee-${B}`),
    `/organizations/${a}/people/${b}`,
  );
  assert.equal(
    toBrowserPath(`/organizations/${a}/people/${b}`),
    `/organizations/${A}/people/${B}`,
  );
});

void test('a claimed site uses its names, with its operation implied', () => {
  registerSiteAddress({
    organizationId: a,
    siteId: b,
    operationId: c,
    organizationSlug: 'grace-church',
    siteSlug: 'main',
  });
  const base = '/o/grace-church/main';
  roundTrip(
    `/organizations/${a}/sites/${b}/settings/rooms`,
    `${base}/settings/rooms`,
  );
  roundTrip(`/organizations/${a}/sites/${b}/launch`, `${base}/launch`);
  const operation = `/organizations/${a}/operations/${c}/sites/${b}`;
  roundTrip(
    `${operation}/website?launchId=${d}`,
    `${base}/website?launchId=${D}`,
  );
  roundTrip(
    `${operation}/launches/${d}/studio`,
    `${base}/launches/${D}/studio`,
  );
  assert.equal(toAppPath(base), `/organizations/${a}/sites/${b}/settings`);
  // Another operation cannot be implied, so its address names it.
  roundTrip(
    `/organizations/${a}/operations/${d}/sites/${b}/website`,
    `/organizations/${A}/operations/${D}/sites/${B}/website`,
  );
});

void test('an unknown site name is left for the resolver', () => {
  assert.equal(
    toAppPath('/o/grace-church/main/launch'),
    '/o/grace-church/main/launch',
  );
  registerSiteAddress({
    organizationId: a,
    siteId: b,
    organizationSlug: 'grace-church',
    siteSlug: 'main',
  });
  assert.equal(
    toAppPath('/o/grace-church/main/website'),
    '/o/grace-church/main/website',
  );
});

void test('a renamed site shows its new name and still reads its old one', () => {
  const site = { organizationId: a, siteId: b, organizationSlug: 'grace' };
  const rooms = `/organizations/${a}/sites/${b}/settings/rooms`;
  registerSiteAddress({ ...site, siteSlug: 'main' });
  registerSiteAddress({ ...site, siteSlug: 'riverside' });
  assert.equal(toBrowserPath(rooms), '/o/grace/riverside/settings/rooms');
  assert.equal(toAppPath('/o/grace/main/settings/rooms'), rooms);
});

void test('loaded results name classes and programs, never people', () => {
  learnAddressNames({
    items: [
      {
        personId: a,
        personName: 'Ada Lovelace',
        learnerId: d,
        learnerName: 'Mila Harbor',
        eventId: d,
        title: 'Counseling',
        placement: { classId: b, classTitle: 'Algebra 1' },
      },
      { deploymentId: c, deploymentName: 'Fall Robotics' },
    ],
  });
  assert.equal(toBrowserPath(`/classes/${b}`), `/classes/algebra-1-${B}`);
  assert.equal(
    toBrowserPath(`/deployments/${c}`),
    `/deployments/fall-robotics-${C}`,
  );
  assert.equal(
    toBrowserPath(`/organizations/${c}/people/${a}`),
    `/organizations/fall-robotics-${C}/people/${A}`,
  );
  assert.equal(
    toBrowserPath(`/calendar/appointments/${d}`),
    `/calendar/appointments/${D}`,
  );
});

void test('tokens, codes and free text are never rewritten', () => {
  for (const path of [
    `/go/${A}`,
    `/unsubscribe/${A}`,
    `/unsubscribe/notifications/${A}`,
    `/reports/some-report-${A}`,
    `/auth/callback?code=${A}&state=${B}`,
    `/organizations?cursor=${C}&name=${A}`,
    `/me/settings/${A}`,
  ])
    assert.equal(toAppPath(path), path);
  assert.equal(toBrowserPath(`/unsubscribe/${a}`), `/unsubscribe/${a}`);
  assert.equal(toBrowserPath('https://example.org/x'), 'https://example.org/x');
});
