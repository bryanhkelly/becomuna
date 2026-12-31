import assert from 'node:assert/strict';
import test from 'node:test';
import { classesWithSeatToOffer } from '../src/lib/class-waitlists.js';
import type { WaitingPerson } from '../src/lib/admission-follow-up.js';
import { availableQueues } from '../src/lib/enrollment-queues.js';
import { presentNotification } from '../src/lib/notification-presentation.js';

const waiting = (over: Partial<WaitingPerson>) =>
  ({
    classId: 'a',
    classTitle: 'Class A',
    state: 'waiting',
    registrationOpen: true,
    openSeats: 1,
    waitsForEarlier: false,
    ...over,
  }) as WaitingPerson;

void test('a seat is offered once per class, only where one is free and somebody waits', () => {
  assert.deepEqual(
    classesWithSeatToOffer([
      waiting({}),
      waiting({}),
      waiting({ classId: 'full', openSeats: 0 }),
      waiting({ classId: 'closed', registrationOpen: false }),
      waiting({ classId: 'later', waitsForEarlier: true }),
      waiting({ classId: 'held', state: 'offered' }),
      waiting({ classId: 'b', classTitle: 'Class B', openSeats: null }),
    ]),
    [
      { value: 'a', label: 'Class A' },
      { value: 'b', label: 'Class B' },
    ],
  );
});

void test('waitlists, deferrals and progress are for enrollment staff', () => {
  const queues = ['waitlists', 'deferred', 'progress'] as const;
  const staff = availableQueues(['write_enrollment'], 'operation');
  const reader = availableQueues(['read_academic_record'], 'operation');
  for (const queue of queues) {
    assert.ok(staff.includes(queue));
    assert.ok(!reader.includes(queue));
  }
});

void test('a held seat names the class, the learner and the time, and opens registration', () => {
  const notice = {
    id: 'n',
    state: 'unread' as const,
    createdAt: '2027-01-17T18:00:00Z',
    snoozedUntil: null,
    muted: false,
    kind: 'workflow',
    payload: {
      event: 'class.seat.offered',
      reservationId: '550e8400-e29b-41d4-a716-446655440000',
      classId: '550e8400-e29b-41d4-a716-446655440001',
      family: true,
    },
    context: {
      title: 'Nutrition',
      learnerId: 'child',
      learnerName: 'Lena',
      endsAt: '2027-01-18T18:00:00.000Z',
    },
  };
  const shown = presentNotification(notice, { family: true });
  assert.match(JSON.stringify(shown), /Nutrition/);
  assert.match(JSON.stringify(shown), /Lena/);
  assert.match(JSON.stringify(shown), /until .*2027/);
  assert.match(
    JSON.stringify(shown),
    /register\/550e8400-e29b-41d4-a716-446655440001\?personId=child/,
  );
});
