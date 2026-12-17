import assert from 'node:assert/strict';
import test from 'node:test';
import {
  activityPartition,
  calendarPeriodCounts,
  classProgressContexts,
  progressMeasureValues,
} from '../src/lib/reporting-measures.js';

const source = {
  completedActivityCount: 3,
  activityCount: 5,
  verifiedLearningMinutes: '123.456789',
  activeStudySeconds: 240,
};

void test('activity partition reconciles to the API denominator', () => {
  const result = activityPartition(source);
  assert.equal(result?.total, 5);
  assert.deepEqual(
    result?.points.map((point) => point.value),
    [3, 2],
  );
  assert.equal(progressMeasureValues(source).activities, '3 / 5');
});

void test('zero activities are a valid empty projection', () => {
  const result = activityPartition({
    ...source,
    completedActivityCount: 0,
    activityCount: 0,
  });
  assert.equal(result?.total, 0);
  assert.deepEqual(
    result?.points.map((point) => point.value),
    [0, 0],
  );
});

void test('invalid partitions cannot become misleading charts', () => {
  for (const count of [-1, 6, 1.5, NaN, Infinity]) {
    const invalid = { ...source, completedActivityCount: count };
    assert.equal(activityPartition(invalid), null);
    assert.equal(progressMeasureValues(invalid).activities, 'Unavailable');
  }
});

void test('time values retain exact decimal precision and distinct units', () => {
  const values = progressMeasureValues(source);
  assert.equal(values.minutes, '123.456789');
  assert.equal(values.seconds, 240);
  const invalid = progressMeasureValues({
    ...source,
    verifiedLearningMinutes: '-1',
    activeStudySeconds: NaN,
  });
  assert.equal(invalid.minutes, 'Unavailable');
  assert.equal(invalid.seconds, 'Unavailable');
});

void test('measure context discloses source, scope and missing historical basis', () => {
  const context = classProgressContexts('Class A', '2026-12-05T10:00:00Z');
  assert.equal(context.activities.scope, 'Class A');
  assert.equal(context.minutes.asOf, '2026-12-05T10:00:00Z');
  assert.notEqual(context.minutes.id, context.seconds.id);
  assert.match(context.activities.period, /not a historical interval/);
  assert.match(context.minutes.verification, /not a certified/);
});

void test('calendar counts require complete distinct source records', () => {
  const items = [
    { id: 'a', source: 'learning' as const },
    { id: 'b', source: 'event' as const },
  ];
  assert.deepEqual(calendarPeriodCounts(items, true), {
    total: 2,
    learning: 1,
    events: 1,
    personal: 0,
  });
  assert.equal(calendarPeriodCounts(items, false), null);
  assert.equal(calendarPeriodCounts([...items, ...items], true), null);
  assert.deepEqual(
    calendarPeriodCounts(
      [...items, { id: 'c', source: 'personal' as const }],
      true,
    ),
    { total: 2, learning: 1, events: 1, personal: 1 },
  );
  assert.equal(
    calendarPeriodCounts([{ id: 'x', source: 'conference' }], true),
    null,
  );
  assert.deepEqual(calendarPeriodCounts([], true), {
    total: 0,
    learning: 0,
    events: 0,
    personal: 0,
  });
});
