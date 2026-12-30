import assert from 'node:assert/strict';
import test from 'node:test';
import {
  assignKind,
  gradeCategoriesProblem,
  gradeCategoriesText,
  gradeCategoryDrafts,
  gradeCategorySettings,
  totalWeight,
  type GradeCategoryDraft,
} from '../src/lib/grade-categories.js';
import {
  breakdownText,
  gradingSettingsFrom,
  uncategorizedWork,
} from '../src/lib/grading.js';

const homework: GradeCategoryDraft = {
  id: 'homework',
  name: 'Homework',
  weight: '40',
  dropLowest: '1',
  kinds: ['assignment'],
};
const tests: GradeCategoryDraft = {
  id: 'tests',
  name: 'Tests',
  weight: '60',
  dropLowest: '0',
  kinds: [],
};
const WEIGHTED = 'weighted_categories';

void test('weights must add up to 100 without decimal noise', () => {
  assert.equal(gradeCategoriesProblem([homework, tests], WEIGHTED), undefined);
  const thirds = ['33.33', '33.33', '33.34'].map((weight, index) => ({
    ...tests,
    id: `t${index}`,
    name: `T${index}`,
    weight,
  }));
  assert.equal(totalWeight(thirds), 100);
  assert.equal(gradeCategoriesProblem(thirds, WEIGHTED), undefined);
  assert.match(gradeCategoriesProblem([homework], WEIGHTED) ?? '', /40%/);
  assert.ok(gradeCategoriesProblem([], WEIGHTED));
  assert.equal(gradeCategoriesProblem([], 'total_points'), undefined);
  for (const wrong of [
    { name: ' ' },
    { name: 'tests' },
    { weight: '0' },
    { weight: 'forty' },
    { dropLowest: '1.5' },
    { dropLowest: '21' },
  ])
    assert.ok(
      gradeCategoriesProblem([{ ...homework, ...wrong }, tests], WEIGHTED),
      JSON.stringify(wrong),
    );
});

void test('each kind of work goes to one category', () => {
  const moved = assignKind([homework, tests], 'assignment', 'tests');
  assert.deepEqual(
    moved.map(({ kinds }) => kinds),
    [[], ['assignment']],
  );
  assert.deepEqual(
    assignKind(moved, 'assignment', '').map(({ kinds }) => kinds),
    [[], []],
  );
});

void test('saving other settings keeps the categories', () => {
  const view = {
    method: 'weighted_categories' as const,
    categories: [
      {
        key: 'homework',
        name: 'Homework',
        weight: 40,
        dropLowest: 1,
        kinds: ['assignment' as const],
      },
      { key: 'tests', name: 'Tests', weight: 60, dropLowest: 0, kinds: [] },
    ],
    missing: 'zero' as const,
    missingPercent: null,
    missingGraceDays: 0,
    ungraded: 'block' as const,
    undated: 'block' as const,
  };
  const saved = gradingSettingsFrom({ ...view, missing: 'exclude' });
  assert.equal(saved.method, 'weighted_categories');
  assert.deepEqual(saved.categories, view.categories);
  assert.deepEqual(gradeCategoryDrafts(view.categories), [homework, tests]);
  // Removing every category is said, so that inherited ones do not return.
  assert.deepEqual(
    gradeCategorySettings({
      ...view,
      method: 'total_points',
      gradeCategories: [],
    }),
    { method: 'total_points' },
  );
  // Total points has no weights to send.
  assert.equal(
    'weight' in
      (gradeCategorySettings({ ...view, method: 'total_points' })
        .categories?.[0] ?? {}),
    false,
  );
  assert.equal(
    gradeCategoriesText(view),
    'Weighted: Homework 40% (lowest 1 dropped), Tests 60%',
  );
});

void test('a breakdown reads plainly', () => {
  const category = {
    key: 'a',
    name: 'Homework',
    weight: 40,
    earnedPoints: '9',
    possiblePoints: '10',
    percentage: '90.00',
    dropped: ['Essay'],
  };
  assert.equal(breakdownText(null), '');
  assert.equal(
    breakdownText({
      method: 'weighted_categories',
      categories: [
        category,
        { ...category, key: 'b', name: 'Tests', percentage: null, dropped: [] },
      ],
      uncategorized: [],
    }),
    'Homework 90% (1 dropped) · Tests not graded yet',
  );
});

void test('work without a category is named once for the whole class', () => {
  const left = (
    method: 'total_points' | 'weighted_categories',
    ...uncategorized: string[]
  ) => ({ method, categories: [], uncategorized });
  assert.deepEqual(
    uncategorizedWork([
      left('weighted_categories', 'Quiz'),
      null,
      left('weighted_categories', 'Quiz', 'Paper test'),
    ]),
    ['Quiz', 'Paper test'],
  );
  assert.deepEqual(uncategorizedWork([left('total_points', 'Quiz')]), []);
});
