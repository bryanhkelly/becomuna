import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  projectionCursor,
  readProjectionCursor,
} from '../src/foundation/projection-page.js';
import {
  requirePersonalParticipation,
  validatePersonalCalendarEvent,
  validatePersonalCalendarRange,
  validateWorkDay,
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

void test('the Work queue takes the reader’s own day, near the present', () => {
  const now = Date.parse('2027-03-14T18:00:00Z');
  assert.doesNotThrow(() =>
    validateWorkDay('2027-03-14T05:00:00Z', '2027-03-15T04:00:00Z', now),
  );
  for (const [start, end] of [
    ['2027-03-14T05:00:00Z', '2027-03-14T06:00:00Z'],
    ['2027-03-14T05:00:00Z', '2027-03-20T05:00:00Z'],
    ['2026-03-14T05:00:00Z', '2026-03-15T05:00:00Z'],
    ['invalid', 'invalid'],
  ] as const) {
    assert.throws(() => validateWorkDay(start, end, now));
  }
});

void test('a Work queue cursor keeps its exact place and its own list', () => {
  const kinds = ['boolean', 'time', 'key'] as const;
  const id = 'attendance-gaps:27400000-0000-4000-8000-000000000001:2027-03-14';
  const place = [true, '2027-03-14T18:00:00.123456Z', id];
  const cursor = projectionCursor('work-items:', place);
  assert.deepEqual(readProjectionCursor(cursor, 'work-items:', kinds), place);
  assert.throws(() => readProjectionCursor(cursor, 'work-items:grade', kinds));
  assert.throws(() =>
    readProjectionCursor(
      projectionCursor('work-items:', [true, null, "x' or 1"]),
      'work-items:',
      kinds,
    ),
  );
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
  assert.throws(() =>
    validatePersonalCalendarEvent(
      '2020-01-01T18:00:00Z',
      '2020-01-01T19:00:00Z',
    ),
  );
  assert.doesNotThrow(() =>
    validatePersonalCalendarEvent(
      '2020-01-01T18:00:00Z',
      '2020-01-01T19:30:00Z',
      { previousStart: '2020-01-01T18:00:00Z' },
    ),
  );
});

void test('personal calendar migration wraps and records the forward artifact', () => {
  const migration = readFileSync(
    new URL(
      '../../../packages/database/schema/migrations/0073-personal-calendar-operations.sql',
      import.meta.url,
    ),
    'utf8',
  );
  const transactionStart = migration.indexOf('BEGIN;');
  const forward = migration.indexOf(
    '\\ir ../forward/0073-personal-calendar-operations.sql',
  );
  const ledger = migration.indexOf(
    "VALUES ('0073-personal-calendar-operations',:'model_sha256',:'schema_sha256');",
  );
  const transactionEnd = migration.indexOf('COMMIT;');

  assert.match(migration, /WHERE version='0072-staff-invitation-withdrawal'/);
  assert.match(
    migration,
    /model_sha256='5a6e50419e8c00db1fce013fef052664a999413f4912e1a7a7f7a5fd7076f82f'/,
  );
  assert.match(
    migration,
    /schema_sha256='aaf85400b229c741928891d693fc387ae4adcd8a487cc89eee0c63e73c477adf'/,
  );
  assert.match(
    migration,
    /0073-personal-calendar-operations is already recorded; refusing to execute it again/,
  );
  assert.ok(transactionStart >= 0, 'migration starts a transaction');
  assert.ok(
    transactionStart < forward,
    'forward artifact runs in the transaction',
  );
  assert.ok(forward < ledger, 'ledger follows the forward artifact');
  assert.ok(ledger < transactionEnd, 'ledger is committed with the migration');
});

void test('personal calendar upsert avoids output-variable ambiguity', () => {
  const forward = readFileSync(
    new URL(
      '../../../packages/database/schema/forward/0073-personal-calendar-operations.sql',
      import.meta.url,
    ),
    'utf8',
  );

  assert.match(
    forward,
    /VALUES\(calendar_id,p_operation,'Personal calendar',p_timezone,actor_id\)\s+ON CONFLICT DO NOTHING;/,
  );
});
