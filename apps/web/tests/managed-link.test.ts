import assert from 'node:assert/strict';
import test from 'node:test';
import {
  managedBrowserDestination,
  resolvedLearningPath,
  classLinkWindow,
  classLinkActions,
  validManagedCode,
} from '../src/lib/managed-link.js';

void test('maps only implemented learning destinations', () => {
  assert.equal(managedBrowserDestination('/learn/enroll'), '/discover');
  assert.equal(managedBrowserDestination('/learn/my-activity'), '/learning');
  assert.equal(managedBrowserDestination('/learn/my-courses'), '/learning');
});

void test('does not redirect to unimplemented paths or external authorities', () => {
  for (const destination of [
    '/apply/community',
    '/api/v1/auth/sessions/current',
    '/learn/enroll?release=another',
    '/learn/../admin',
    '//evil.test',
    'https://evil.test',
    '/go/another-code',
    '/learn/%2f%2fevil.test',
  ]) {
    assert.equal(managedBrowserDestination(destination), null, destination);
  }
});

void test('managed code validation rejects path syntax', () => {
  assert.equal(validManagedCode('digital-skills'), true);
  for (const code of ['', 'short', '../secret', 'a%2fb', 'x'.repeat(81)]) {
    assert.equal(validManagedCode(code), false, code);
  }
});

const classId = 'f12f27dc-dc0a-4195-b9ad-e1049154700d';
const classLink = {
  id: 'c3357e05-1709-4c61-ad10-634205b846fe',
  kind: 'class' as const,
  websiteId: null,
  classId,
  siteId: null,
  destination: null,
};

void test('class links open the registration read without an enrollment action', () => {
  assert.equal(resolvedLearningPath(classLink), '/register/' + classId);
  for (const id of [
    null,
    '',
    '../../admin',
    classId + '?grant=other',
    classId + '/extra',
  ]) {
    assert.equal(resolvedLearningPath({ ...classLink, classId: id }), null);
  }
  assert.equal(resolvedLearningPath({ ...classLink, siteId: classId }), null);
  assert.equal(
    resolvedLearningPath({ ...classLink, destination: '/learn/enroll' }),
    null,
  );
  assert.equal(
    resolvedLearningPath({
      ...classLink,
      kind: 'site',
      classId: null,
      siteId: classId,
    }),
    null,
  );
});

void test('typed website responses still use only approved browser destinations', () => {
  const website = {
    ...classLink,
    kind: 'website' as const,
    websiteId: classId,
    classId: null,
    destination: '/learn/enroll',
  };
  assert.equal(resolvedLearningPath(website), '/discover');
  assert.equal(
    resolvedLearningPath({ ...website, destination: 'https://example.org' }),
    null,
  );
  assert.equal(resolvedLearningPath({ ...website, classId }), null);
});
void test('availability requires a start and preserves expiry ordering across time zones', () => {
  const start = '2027-01-15T09:00:00-08:00';
  assert.deepEqual(classLinkWindow(start, ''), {
    startsAt: '2027-01-15T17:00:00.000Z',
    expiresAt: null,
  });
  assert.equal(
    classLinkWindow(start, '2027-01-15T18:00Z').expiresAt,
    '2027-01-15T18:00:00.000Z',
  );
  for (const end of ['invalid', start, '2027-01-15T16:00Z'])
    assert.throws(() => classLinkWindow(start, end));
  assert.throws(() => classLinkWindow('', ''));
});

void test('managed link actions follow the returned lifecycle state', () => {
  assert.deepEqual(classLinkActions('active'), ['pause', 'revoke']);
  assert.deepEqual(classLinkActions('scheduled'), ['pause', 'revoke']);
  assert.deepEqual(classLinkActions('paused'), ['resume', 'revoke']);
  assert.deepEqual(classLinkActions('expired'), ['revoke']);
  assert.deepEqual(classLinkActions('unavailable'), ['revoke']);
  assert.deepEqual(classLinkActions('revoked'), []);
  assert.deepEqual(classLinkActions('unknown'), []);
});
