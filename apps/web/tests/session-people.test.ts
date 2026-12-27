import assert from 'node:assert/strict';
import test from 'node:test';
import {
  messageHref,
  organizationPeopleHref,
  type CirclePerson,
} from '../src/lib/my-people-presentation.js';
import { nearbySessions, sessionCircles } from '../src/lib/session-people.js';

type Session = Parameters<typeof nearbySessions>[0][number];
const session = (fields: Partial<Session>) =>
  ({
    id: 's',
    classId: 'c1',
    title: 'Clay',
    state: 'scheduled',
    startsAt: '2026-12-27T12:00:00Z',
    ...fields,
  }) as Session;
const learner = (personId: string) => ({
  personId,
  givenName: personId,
  familyName: 'Harbor',
});

void test('only uncancelled sessions near today are read, nearest first', () => {
  assert.deepEqual(
    nearbySessions(
      [
        session({ id: 'next-week', startsAt: '2027-01-03T12:00:00Z' }),
        session({ id: 'yesterday', startsAt: '2026-12-26T12:00:00Z' }),
        session({ id: 'last-month', startsAt: '2026-11-26T12:00:00Z' }),
        session({ id: 'cancelled', state: 'cancelled' }),
      ],
      Date.parse('2026-12-27T12:00:00Z'),
    ).map((item) => item.id),
    ['yesterday', 'next-week'],
  );
});

void test('a facilitator sees each session learner once and no message offer', () => {
  const circles = sessionCircles(
    [
      { session: session({}), participants: [learner('a'), learner('b')] },
      { session: session({}), participants: [learner('b'), learner('c')] },
      {
        session: session({ classId: 'taught' }),
        participants: [learner('d')],
      },
    ],
    new Set(['taught']),
  );
  assert.deepEqual(
    circles.map((circle) => [
      circle.label,
      circle.people.map((person) => person.personId),
    ]),
    [['Clay', ['a', 'b', 'c']]],
  );
  assert.ok(
    circles.every((circle) =>
      circle.people.every((person) => person.messageClassId === null),
    ),
  );
});

void test('Message opens Messages with the person chosen, only when allowed', () => {
  const person = (messageClassId: string | null) => ({
    personId: 'p1',
    connections: [
      {
        circle: { kind: 'class' as const, id: 'c1', label: 'Clay', people: [] },
        person: { messageClassId } as CirclePerson,
      },
    ],
  });
  assert.equal(messageHref(person('c1')), '/messages?classId=c1&person=p1');
  assert.equal(messageHref(person(null)), undefined);
});

void test('an organization opens inside People', () => {
  assert.equal(organizationPeopleHref('o1'), '/people?view=organization%3Ao1');
});
