import assert from 'node:assert/strict';
import test from 'node:test';
import { meetingAvailability } from '../src/lib/meeting-availability.js';

const startsAt = '2026-12-05T12:00:00.000Z';
const endsAt = '2026-12-05T13:00:00.000Z';
const scheduled = {
  deliveryMode: 'online_live',
  state: 'scheduled',
  startsAt,
  endsAt,
};

void test('the join action respects the canonical session window', () => {
  assert.equal(
    meetingAvailability(scheduled, Date.parse(startsAt) - 1, 'learner').status,
    'upcoming',
  );
  // Staff open it half an hour early, to set up the room.
  const early = Date.parse(startsAt) - 30 * 60_000;
  assert.equal(meetingAvailability(scheduled, early).canJoin, true);
  assert.equal(meetingAvailability(scheduled, early - 1).status, 'upcoming');
  assert.equal(
    meetingAvailability(scheduled, Date.parse(startsAt)).canJoin,
    true,
  );
  assert.equal(
    meetingAvailability(scheduled, Date.parse(endsAt) - 1).canJoin,
    true,
  );
  assert.equal(
    meetingAvailability(scheduled, Date.parse(endsAt)).status,
    'ended',
  );
});

void test('unavailable delivery modes, cancelled and malformed sessions fail closed', () => {
  assert.equal(
    meetingAvailability(
      { ...scheduled, deliveryMode: 'self_paced' },
      Date.parse(startsAt),
    ).status,
    'not_online',
  );
  assert.equal(
    meetingAvailability(
      { ...scheduled, state: 'cancelled' },
      Date.parse(startsAt),
    ).canJoin,
    false,
  );
  assert.equal(
    meetingAvailability(
      { ...scheduled, state: 'completed' },
      Date.parse(startsAt),
    ).canJoin,
    false,
  );
  assert.equal(
    meetingAvailability({ ...scheduled, startsAt: null }, Date.parse(startsAt))
      .canJoin,
    false,
  );
  assert.equal(
    meetingAvailability(
      { ...scheduled, endsAt: startsAt },
      Date.parse(startsAt),
    ).canJoin,
    false,
  );
});

void test('facilitated meeting links are launched by staff, not individual learners', () => {
  const facilitated = { ...scheduled, deliveryMode: 'facilitated' };
  assert.equal(
    meetingAvailability(facilitated, Date.parse(startsAt), 'learner').status,
    'staff_only',
  );
  assert.equal(
    meetingAvailability(facilitated, Date.parse(startsAt), 'staff').canJoin,
    true,
  );
  assert.equal(
    meetingAvailability(scheduled, Date.parse(startsAt), 'learner').canJoin,
    true,
  );
});
