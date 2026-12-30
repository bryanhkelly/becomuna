import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  likelyTask,
  schoolClock,
  schoolInstant,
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
