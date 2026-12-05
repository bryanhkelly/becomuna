import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildNavigationLink,
  friendlySiteBase,
  validFriendlySlug,
} from '../src/url-destinations.js';

const id = '550e8400-e29b-41d4-a716-446655440000';
const compact = 'VQ6EAOKbQdSnFkRmVUQAAA';

void test('private destinations use compact IDs in paths and query selectors', () => {
  assert.deepEqual(buildNavigationLink({ kind: 'class', classId: id }), {
    href: '/class/' + compact,
    audience: 'private-workspace',
  });
  assert.equal(
    buildNavigationLink({ kind: 'assignment', assignmentId: id }).href,
    '/student/assignments/' + compact,
  );
  assert.equal(
    buildNavigationLink({ kind: 'action', actionId: id }).href,
    '/actions/' + compact,
  );
  assert.equal(
    buildNavigationLink({ kind: 'site-profile', siteId: id }).href,
    '/sites/' + compact + '/profile',
  );
  assert.equal(
    buildNavigationLink({ kind: 'site-launch', siteId: id }).href,
    '/launch/site?siteId=' + compact,
  );
  assert.equal(
    buildNavigationLink({ kind: 'site-website', siteId: id }).href,
    '/site-website?siteId=' + compact,
  );
});

void test('friendly site destinations retain an explicit private audience', () => {
  const identity = { organizationSlug: 'fellowship', siteSlug: 'antioch' };
  assert.equal(friendlySiteBase(identity), '/o/fellowship/antioch');
  assert.deepEqual(
    buildNavigationLink({ kind: 'site-launch', siteId: id, identity }),
    {
      href: '/o/fellowship/antioch/launch',
      audience: 'private-workspace',
    },
  );
  for (const value of ['', 'a/b', '..', 'a%2fb', 'a?b', 'a'.repeat(81)]) {
    assert.equal(validFriendlySlug(value), false);
    assert.throws(() => friendlySiteBase({ ...identity, siteSlug: value }));
  }
});

void test('managed links are classified separately and reject unsafe values', () => {
  assert.deepEqual(
    buildNavigationLink({ kind: 'go', code: 'digital-skills' }),
    {
      href: '/go/digital-skills',
      audience: 'managed-distribution',
    },
  );
  for (const value of ['https://evil.test', '../secret', 'a%2fb', 'short']) {
    assert.throws(() => buildNavigationLink({ kind: 'go', code: value }));
  }
  assert.throws(() =>
    buildNavigationLink({ kind: 'class', classId: '../secret' }),
  );
});
