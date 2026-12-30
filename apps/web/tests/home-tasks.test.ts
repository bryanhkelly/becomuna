import assert from 'node:assert/strict';
import test from 'node:test';
import { homeReads, scheduleEntries } from '../src/lib/home-tasks.js';

void test('a failed list is reported, not shown as empty', () => {
  const read = { loading: false, error: null, data: {} };
  assert.deepEqual(homeReads([read]), { loading: false, failed: false });
  assert.deepEqual(
    homeReads([
      read,
      { loading: false, error: new Error('x'), data: undefined },
    ]),
    { loading: false, failed: true },
  );
});

void test('schedule entries open the calendar and keep to the day range', () => {
  const id = '11111111-1111-4111-8111-111111111111';
  const item = {
    id,
    source: 'teaching',
    title: 'Robotics',
    startsAt: '2026-12-27T15:00:00Z',
    endsAt: '2026-12-27T16:00:00Z',
  };
  const range = {
    startsAt: '2026-12-27T00:00:00Z',
    endsAt: '2026-12-28T00:00:00Z',
  };
  const entries = scheduleEntries(
    [
      item,
      {
        ...item,
        startsAt: '2026-12-29T15:00:00Z',
        endsAt: '2026-12-29T16:00:00Z',
      },
    ],
    range,
  );
  assert.deepEqual(
    entries.map((entry) => entry.recordHref),
    [`/calendar/teaching/${id}`],
  );
});
