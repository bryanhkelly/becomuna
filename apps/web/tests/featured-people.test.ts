import assert from 'node:assert/strict';
import test from 'node:test';
import {
  featuredRoleLabel,
  parseFeaturedPeople,
} from '../src/lib/featured-people.js';

const faculty = {
  displayName: 'Jordan Lee',
  title: 'Leadership educator',
  biography: 'Facilitates leadership development.',
  expertise: ['Leadership', 'Community education'],
  role: 'faculty',
};

void test('approved featured profiles preserve server order and role labels', () => {
  const speaker = { ...faculty, displayName: 'Alex Rivera', role: 'speaker' };
  const result = parseFeaturedPeople([speaker, faculty]);
  assert.deepEqual(result, [speaker, faculty]);
  assert.equal(featuredRoleLabel('speaker'), 'Guest speaker');
  assert.equal(featuredRoleLabel('teacher'), 'Teacher');
  assert.notEqual(result[1]?.expertise, faculty.expertise);
});

void test('private fields and draft selections are never interpreted as public people', () => {
  for (const item of [
    { ...faculty, personId: 'private-id' },
    { ...faculty, consentId: 'consent-id' },
    { ...faculty, birthDate: '2000-01-01' },
    { ...faculty, photoUrl: 'https://example.org/unreleased.jpg' },
    { profileVersionId: 'draft', consentId: 'draft', role: 'faculty' },
    { ...faculty, role: '__proto__' },
    { ...faculty, role: 'administrator' },
    { ...faculty, displayName: ' ' },
    { ...faculty, biography: null },
    { ...faculty, expertise: [42] },
    { ...faculty, expertise: [''] },
    { ...faculty, biography: 'x'.repeat(4001) },
  ]) {
    assert.deepEqual(parseFeaturedPeople([item]), []);
  }
});

void test('missing, revoked, malformed or excessive collections remain empty', () => {
  for (const value of [
    undefined,
    null,
    {},
    [],
    Array.from({ length: 31 }, () => faculty),
  ]) {
    assert.deepEqual(parseFeaturedPeople(value), []);
  }
  assert.deepEqual(parseFeaturedPeople([null, faculty, {}]), [faculty]);
});
