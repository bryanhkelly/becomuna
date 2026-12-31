import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isPersonalContext } from '../src/lib/personal-context.js';
import {
  isAdultBirthDate,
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

void test('registration commands use the guardian actor rather than a represented child', () => {
  const actor = { personId: 'guardian' };
  assert.equal(
    isPersonalContext({
      actor,
      context: { grantKind: 'self', representedPersonId: 'guardian' },
    }),
    true,
  );
  assert.equal(
    isPersonalContext({
      actor,
      context: { grantKind: 'guardian', representedPersonId: 'child' },
    }),
    false,
  );
  assert.equal(isPersonalContext(undefined), false);
});

void test('a guardian can select multiple distinct currently authorized children', () => {
  const now = Date.parse('2026-12-05T12:00:00Z');
  const base = { scope: { enrollment: true }, validFrom: null, validTo: null };
  assert.deepEqual(
    enrollmentDependents(
      [
        { ...base, personId: 'first-child' },
        { ...base, personId: 'second-child' },
        { ...base, personId: 'first-child' },
        { ...base, personId: 'expired-child', validTo: '2026-12-01T00:00:00Z' },
      ],
      now,
    ).map((item) => item.personId),
    ['first-child', 'second-child'],
  );
});

void test("a birth date is an adult's from the 18th birthday", () => {
  // Noon UTC is when the last place on earth begins December 28.
  const today = new Date('2026-12-28T12:00:00Z');
  const before = new Date('2026-12-28T11:59:59Z');
  assert.equal(isAdultBirthDate('2008-12-28', before), false);
  assert.equal(isAdultBirthDate('2008-12-28', today), true);
  assert.equal(isAdultBirthDate('2008-12-29', today), false);
  assert.equal(isAdultBirthDate('1960-02-29', today), true);
  for (const value of ['', '1900-01-01', 'soon'])
    assert.equal(isAdultBirthDate(value, today), false);
});
