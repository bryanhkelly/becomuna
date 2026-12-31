import assert from 'node:assert/strict';
import test from 'node:test';
import type { CurriculumActivity } from '../src/lib/learner-data.js';
import {
  inLessonOrder,
  nextIncompleteActivity,
  releasedGradeValue,
  selectCurriculumActivity,
} from '../src/lib/learner-rules.js';

function activity(id: string, completedAt: string | null): CurriculumActivity {
  return {
    activityId: id,
    lessonId: `lesson-${id}`,
    lessonTitle: `Lesson ${id}`,
    unitId: `unit-${id}`,
    unitTitle: `Unit ${id}`,
    title: `Activity ${id}`,
    kind: 'reading',
    configuration: {},
    lessonPosition: 1,
    activityPosition: 1,
    completedAt,
    assetIds: [],
  };
}

void test('resume selects the next incomplete authoritative activity', () => {
  const completed = activity('1', '2026-12-01T12:00:00Z');
  const next = activity('2', null);
  const later = activity('3', null);
  assert.equal(nextIncompleteActivity([completed, next, later]), next);
});

void test('resume is undefined only when every returned activity is complete', () => {
  assert.equal(
    nextIncompleteActivity([
      activity('1', '2026-12-01T12:00:00Z'),
      activity('2', '2026-12-02T12:00:00Z'),
    ]),
    undefined,
  );
});

void test('released zero points remain distinct from no grade', () => {
  assert.equal(releasedGradeValue('0'), '0');
  assert.equal(releasedGradeValue(null), 'No score');
  assert.equal(releasedGradeValue(null, 'excused'), 'Excused');
  assert.equal(releasedGradeValue(null, 'missing'), 'Missing');
  assert.equal(releasedGradeValue(null, 'ungraded'), 'No score');
  assert.equal(releasedGradeValue('0', 'scored'), '0');
});

void test('resume deep links select the exact authorized activity, not a fallback', () => {
  const completed = activity('1', '2026-12-01T12:00:00Z');
  const next = activity('2', null);
  const later = activity('3', null);
  const activities = [completed, next, later];
  assert.equal(selectCurriculumActivity(activities, null), next);
  assert.equal(selectCurriculumActivity(activities, '1'), completed);
  assert.equal(selectCurriculumActivity(activities, '3'), later);
  assert.equal(selectCurriculumActivity(activities, 'outside'), undefined);
  assert.equal(selectCurriculumActivity([], null), undefined);
});

void test('activities paged by id are put back in lesson and activity order', () => {
  const at = (
    id: string,
    unitId: string,
    lesson: number,
    position: number,
  ) => ({
    ...activity(id, null),
    unitId,
    lessonPosition: lesson,
    activityPosition: position,
  });
  const listed = [
    at('a', 'one', 2, 2),
    at('b', 'two', 1, 1),
    at('c', 'one', 1, 1),
    at('d', 'one', 2, 1),
  ];
  assert.deepEqual(
    inLessonOrder(listed).map((item) => item.activityId),
    ['c', 'd', 'a', 'b'],
  );
});
