import assert from 'node:assert/strict';
import test from 'node:test';
import {
  parseCurriculumUnits,
  startingUnits,
} from '../src/lib/curriculum-input.js';

void test('curriculum input retains nested lesson and asset references', () => {
  const units = [
    {
      title: 'Digital skills',
      lessons: [
        {
          title: 'Practice',
          activities: [
            {
              title: 'Read',
              kind: 'reading',
              assetId: '550e8400-e29b-41d4-a716-446655440000',
            },
          ],
        },
      ],
    },
  ];
  assert.deepEqual(parseCurriculumUnits(JSON.stringify(units)), units);
});

void test('curriculum input rejects incomplete or malformed nested structures', () => {
  for (const value of [
    [],
    [{}],
    [{ title: 'Unit', lessons: [] }],
    [{ title: 'Unit', lessons: [{ title: 'Lesson', activities: [{}] }] }],
  ]) {
    assert.throws(() => parseCurriculumUnits(JSON.stringify(value)));
  }
});

void test('a next version keeps what each lesson and activity was, through an edit', () => {
  const units = startingUnits([
    {
      title: 'Practice',
      lessons: [
        {
          lessonId: 'l1',
          title: 'First',
          activities: [{ activityId: 'a1', title: 'Read', kind: 'reading' }],
        },
      ],
    },
  ]);
  units[0]!.lessons[0]!.title = ' Renamed ';
  units[0]!.lessons.push({
    title: 'New',
    activities: [{ title: 'Talk', kind: 'discussion' }],
  });
  assert.deepEqual(parseCurriculumUnits(JSON.stringify(units)), [
    {
      title: 'Practice',
      lessons: [
        {
          title: 'Renamed',
          fromLessonId: 'l1',
          activities: [
            { title: 'Read', kind: 'reading', fromActivityId: 'a1' },
          ],
        },
        { title: 'New', activities: [{ title: 'Talk', kind: 'discussion' }] },
      ],
    },
  ]);
  assert.throws(() =>
    parseCurriculumUnits(
      JSON.stringify([
        {
          title: 'Unit',
          lessons: [{ title: 'L', activities: [{ title: 'A', kind: 'odd' }] }],
        },
      ]),
    ),
  );
});
