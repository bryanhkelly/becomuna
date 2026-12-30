import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  deskNote,
  likelyTask,
  moveEarlier,
  phoneProblem,
  schoolClock,
  schoolInstant,
  siblingAuthorization,
  siblingsFor,
  type OfficeSibling,
} from '../src/lib/school-office.js';

const zone = 'America/Los_Angeles';

void test('a time at the desk is read on the school clock, not the browser clock', () => {
  assert.equal(
    schoolInstant('2026-12-30', '09:05', zone),
    '2026-12-30T17:05:00.000Z',
  );
  assert.equal(
    schoolInstant('2026-07-01', '09:05', zone),
    '2026-07-01T16:05:00.000Z',
  );
  assert.equal(
    schoolInstant('2026-07-01', '08:00', 'Pacific/Auckland'),
    '2026-06-30T20:00:00.000Z',
  );
  assert.equal(schoolInstant('2026-12-30', '', zone), null);
});

void test('the day the clocks change keeps its own offsets', () => {
  assert.equal(
    schoolInstant('2026-03-08', '00:30', zone),
    '2026-03-08T08:30:00.000Z',
  );
  assert.equal(
    schoolInstant('2026-03-08', '08:30', zone),
    '2026-03-08T15:30:00.000Z',
  );
});

void test('the school day follows the school, near midnight too', () => {
  assert.deepEqual(schoolClock(new Date('2026-12-30T08:00:00Z'), zone), {
    date: '2026-12-30',
    time: '00:00',
  });
  assert.equal(
    schoolClock(new Date('2026-12-30T07:59:00Z'), zone).date,
    '2026-12-29',
  );
});

void test('the drawer opens on what the student most likely needs', () => {
  assert.equal(
    likelyTask({ status: 'here', needsFollowUp: false }),
    'departure',
  );
  assert.equal(likelyTask({ status: 'missing', needsFollowUp: true }), 'call');
  assert.equal(
    likelyTask({ status: 'absent', needsFollowUp: false }),
    'arrival',
  );
  assert.equal(likelyTask({ status: 'left', needsFollowUp: false }), 'arrival');
});

const sibling = (
  givenName: string,
  status: OfficeSibling['status'],
  release: OfficeSibling['release'] = [],
): OfficeSibling => ({
  enrollmentId: givenName,
  givenName,
  familyName: 'Learner',
  gradeLevel: null,
  status,
  release,
});

void test('a sibling leaves only with someone who may collect them too', () => {
  const aunt = { authorizationId: 'aunt', siblingAuthorizationId: 'aunt-2' };
  const family = [
    sibling('Ben', 'here', [aunt]),
    sibling('Cara', 'here'),
    sibling('Dev', 'missing', [aunt]),
    sibling('Eli', 'left', [aunt]),
  ];
  const names = (kind: 'arrival' | 'departure') =>
    siblingsFor(kind, family).map((item) => item.givenName);
  assert.deepEqual(names('departure'), ['Ben']);
  assert.deepEqual(names('arrival'), ['Dev']);
  assert.equal(siblingAuthorization(family[0]!, 'aunt'), 'aunt-2');
  assert.equal(siblingAuthorization(family[0]!, 'uncle'), undefined);
});

void test('a teacher reads when the desk signed a student out and back in', () => {
  const at = '2026-12-30T19:00:00.000Z';
  const note = {
    kind: 'departure' as const,
    at,
    backAt: null,
    excused: true,
    suggested: 'excused' as const,
  };
  const plain = (text: string) => text.replaceAll('\u202f', ' ');
  assert.equal(plain(deskNote(note, zone)), 'Signed out at 11:00 AM, excused');
  assert.equal(
    plain(deskNote({ ...note, backAt: '2026-12-30T21:00:00.000Z' }, zone)),
    'Signed out at 11:00 AM, back at 1:00 PM, excused',
  );
  assert.equal(
    plain(deskNote({ ...note, kind: 'arrival', excused: false }, zone)),
    'Signed in at 11:00 AM, not excused',
  );
});

void test('contacts move one place earlier, and a phone number has digits', () => {
  assert.deepEqual(moveEarlier(['a', 'b', 'c'], 2), ['a', 'c', 'b']);
  assert.deepEqual(moveEarlier(['a', 'b'], 0), ['a', 'b']);
  assert.equal(phoneProblem(' +1 (555) 010-0100 '), undefined);
  assert.ok(phoneProblem('ask for Nia'));
});
