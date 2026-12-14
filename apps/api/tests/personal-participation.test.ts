import assert from 'node:assert/strict';
import test from 'node:test';
import {
  requirePersonalParticipation,
  validatePersonalCalendarEvent,
  validatePersonalCalendarRange,
} from '../src/modules/workspaces/service.js';

void test('personal participation permits only the authenticated self', () => {
  const actorPersonId = 'person-a';
  assert.doesNotThrow(() =>
    requirePersonalParticipation({
      actorPersonId,
      representedPersonId: actorPersonId,
      grantKind: 'self',
    }),
  );
  for (const grantKind of ['guardian', 'staff', 'self']) {
    assert.throws(() =>
      requirePersonalParticipation({
        actorPersonId,
        representedPersonId: 'person-b',
        grantKind,
      }),
    );
  }
  assert.throws(() =>
    requirePersonalParticipation({
      actorPersonId,
      representedPersonId: actorPersonId,
      grantKind: 'guardian',
    }),
  );
});

void test('personal calendar requires a positive bounded date range', () => {
  assert.doesNotThrow(() =>
    validatePersonalCalendarRange(
      '2026-12-01T00:00:00Z',
      '2027-01-01T00:00:00Z',
    ),
  );
  assert.throws(() =>
    validatePersonalCalendarRange(
      '2027-01-01T00:00:00Z',
      '2026-12-01T00:00:00Z',
    ),
  );
  assert.throws(() =>
    validatePersonalCalendarRange(
      '2026-01-01T00:00:00Z',
      '2027-01-01T00:00:00Z',
    ),
  );
  assert.throws(() => validatePersonalCalendarRange('invalid', 'invalid'));
});

void test('personal calendar events require a positive bounded interval', () => {
  assert.doesNotThrow(() =>
    validatePersonalCalendarEvent(
      '2027-02-01T18:00:00Z',
      '2027-02-01T19:00:00Z',
    ),
  );
  assert.throws(() =>
    validatePersonalCalendarEvent(
      '2027-02-01T19:00:00Z',
      '2027-02-01T18:00:00Z',
    ),
  );
  assert.throws(() =>
    validatePersonalCalendarEvent(
      '2027-01-01T00:00:00Z',
      '2028-01-03T00:00:00Z',
    ),
  );
  assert.throws(() => validatePersonalCalendarEvent('invalid', 'invalid'));
});
