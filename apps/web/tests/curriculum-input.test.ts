import assert from 'node:assert/strict';
import test from 'node:test';
import { parseCurriculumUnits } from '../src/lib/curriculum-input.js';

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
