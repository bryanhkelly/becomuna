import assert from 'node:assert/strict';
import test from 'node:test';
import {
  dailyAgenda,
  localDayRange,
  workspaceLearningAgenda,
} from '../src/lib/daily-agenda.js';

const range = localDayRange(new Date(2026, 11, 17, 12));
const instant = (day: number, hour: number) =>
  new Date(2026, 11, day, hour).toISOString();
const timed = (id: string, startsAt: string, endsAt: string) => ({
  id,
  startsAt,
  endsAt,
});

void test('today uses civil midnight and includes overnight overlaps without adjoining days', () => {
  assert.deepEqual(range, {
    startsAt: instant(17, 0),
    endsAt: instant(18, 0),
  });
  const rows = [
    timed('afternoon', instant(17, 13), instant(17, 14)),
    timed('tomorrow', instant(18, 0), instant(18, 2)),
    timed('overnight', instant(16, 23), instant(17, 1)),
    timed('yesterday', instant(16, 23), instant(17, 0)),
    timed('invalid', instant(17, 12), instant(17, 11)),
    timed('morning', instant(17, 9), instant(17, 10)),
  ];
  assert.deepEqual(
    dailyAgenda(rows, range).map((row) => row.id),
    ['overnight', 'morning', 'afternoon'],
  );
  assert.equal(rows[0]?.id, 'afternoon');
});

void test('learning agenda shows only the resolved organization and operation', () => {
  const row = {
    ...timed('selected', instant(17, 9), instant(17, 10)),
    source: 'learning',
    organizationId: 'org-a',
    operationId: 'op-a',
  };
  const items = [
    row,
    { ...row, id: 'other-organization', organizationId: 'org-b' },
    { ...row, id: 'other-operation', operationId: 'op-b' },
    { ...row, id: 'appointment', source: 'personal' },
    { ...row, id: 'community', source: 'event' },
  ];
  assert.deepEqual(
    workspaceLearningAgenda(items, range, 'org-a', 'op-a').map(
      (item) => item.id,
    ),
    ['selected'],
  );
  assert.deepEqual(
    workspaceLearningAgenda(items, range, 'org-a').map((item) => item.id),
    ['other-operation', 'selected'],
  );
});
