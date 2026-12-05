import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  enrollmentDependents,
  registrationActions,
} from '../src/lib/registration-state.js';

void test('registration only offers current enrollment-purpose guardian authority', () => {
  const now = Date.parse('2026-12-05T12:00:00Z');
  const base = { scope: { enrollment: true }, validFrom: null, validTo: null };
  const records = [
    { ...base, personId: 'allowed' },
    { ...base, personId: 'allowed' },
    {
      ...base,
      personId: 'health-only',
      scope: { enrollment: false, health: true },
    },
    { ...base, personId: 'expired', validTo: '2026-12-05T12:00:00Z' },
    { ...base, personId: 'scheduled', validFrom: '2026-12-06T00:00:00Z' },
    { ...base, personId: 'malformed', validTo: 'invalid' },
  ];
  assert.deepEqual(
    enrollmentDependents(records, now).map((item) => item.personId),
    ['allowed'],
  );
});

void test('registration capacity distinguishes unlimited, unknown, and full', () => {
  const base = { ready: true, windowState: 'open', reservationId: undefined };
  assert.equal(registrationActions({ ...base, remaining: 1 }).enroll, true);
  assert.equal(registrationActions({ ...base, remaining: null }).enroll, true);
  assert.equal(
    registrationActions({ ...base, remaining: undefined }).enroll,
    false,
  );
  assert.equal(registrationActions({ ...base, remaining: -1 }).enroll, false);
  assert.equal(registrationActions({ ...base, remaining: 0 }).waitlist, true);
  assert.equal(
    registrationActions({ ...base, remaining: 0, windowState: 'closed' })
      .waitlist,
    false,
  );
});

void test('held seats and unavailable requests cannot start another enrollment', () => {
  const held = registrationActions({
    ready: true,
    windowState: 'open',
    remaining: 1,
    reservationId: 'hold',
  });
  assert.deepEqual(held, { enroll: false, waitlist: false, claim: true });
  const blocked = registrationActions({
    ready: false,
    windowState: 'open',
    remaining: 1,
    reservationId: 'hold',
  });
  assert.deepEqual(blocked, { enroll: false, waitlist: false, claim: false });
});
