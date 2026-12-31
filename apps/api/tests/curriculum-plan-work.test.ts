import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  reviewCurriculumPlan,
  type CurriculumPlan,
} from '../src/modules/programs/curriculum-plan.js';
import { compileCurriculumScaffold } from '../src/modules/programs/curriculum-scaffold.js';
import {
  examplePlan,
  twoCoursePlan,
} from './integration/support/curriculum-package.js';

const ORGANIZATION = '12345678-1234-4234-8234-123456789abc';

/** What the checker says about the example after one change to it. */
function review(change: (plan: CurriculumPlan) => void, plan = examplePlan()) {
  change(plan);
  const { problems, warnings } = reviewCurriculumPlan(plan);
  const lines = (found: typeof problems) =>
    found.map(({ path, message }) => `${path}: ${message}`);
  return { problems: lines(problems), warnings: lines(warnings) };
}
const quiz = (plan: CurriculumPlan) => plan.lessons[0]!.assessments![0]!;
const task = (plan: CurriculumPlan) => plan.lessons[1]!.assignments![0]!;
const grading = (plan: CurriculumPlan) => plan.courses[0]!.grading!;
const asked = <K extends string>(plan: CurriculumPlan, kind: K) =>
  quiz(plan).questions.find(
    (item): item is Extract<typeof item, { kind: K }> => item.kind === kind,
  )!;

void test('the example plans a quiz, an assignment and grading without problems', () => {
  assert.deepEqual(
    review(() => undefined),
    { problems: [], warnings: [] },
  );
});

void test('names every mistake in planned work at its place in the file', () => {
  const quizAt = 'lessons.0.assessments.0';
  const cases: [(plan: CurriculumPlan) => void, string][] = [
    [
      (plan) => (task(plan).points = 25),
      'lessons.1.assignments.0.rubric: The rubric adds up to 20, not the 25 points of the assignment',
    ],
    [
      (plan) => (task(plan).gradeCategory = 'projects'),
      'lessons.1.assignments.0.gradeCategory: Course air-quality-basics has no grading category projects',
    ],
    [
      (plan) => plan.lessons[1]!.assignments!.push(task(plan)),
      'lessons.1.assignments.1.key: Duplicate key in m1-l2-smoke-day-plan: household-plan',
    ],
    [
      (plan) => quiz(plan).questions.push(quiz(plan).questions[0]!),
      `${quizAt}.questions.5.key: Duplicate key in index-check: hazardous-from`,
    ],
    [
      (plan) => (asked(plan, 'single_choice').answer = 'purple'),
      `${quizAt}.questions.1.answer: No choice has the key purple`,
    ],
    [
      (plan) => asked(plan, 'multiple_choice').answer.push('asthma'),
      `${quizAt}.questions.2.answer: A choice is named twice`,
    ],
    [
      (plan) => {
        const { choices } = asked(plan, 'multiple_choice');
        choices[1]!.text = choices[0]!.text;
      },
      `${quizAt}.questions.2.choices.1.text: Two choices read the same`,
    ],
    [
      (plan) => (asked(plan, 'single_choice').choices[0]!.text = 'Red alert'),
      '',
    ],
    [
      (plan) => (asked(plan, 'multiple_choice').choices[0]!.text = 'Older'),
      `${quizAt}.questions.2.choices.0.text: This is the key of another choice`,
    ],
    [
      (plan) =>
        Object.assign(quiz(plan), {
          purpose: 'formative',
          gradeCategory: 'quizzes',
        }),
      `${quizAt}.gradeCategory: A formative assessment does not count in grades`,
    ],
  ];
  for (const [change, expected] of cases) {
    assert.deepEqual(review(change).problems, expected ? [expected] : []);
  }
});

void test('names every mistake in planned grading', () => {
  const at = 'courses.0.grading';
  const cases: [(plan: CurriculumPlan) => void, string][] = [
    [
      (plan) => (grading(plan).categories![0]!.weight = 50),
      `${at}.categories: The weights add up to 110, not 100`,
    ],
    [
      (plan) => delete grading(plan).categories![1]!.weight,
      `${at}.categories.1.weight: Give every category a weight`,
    ],
    [
      (plan) => (grading(plan).categories![1]!.kinds = ['assessment']),
      `${at}.categories.1.kinds: Two places take assessment`,
    ],
    [
      (plan) => (grading(plan).missing = 'percent'),
      `${at}.missingPercent: Give missingPercent with missing "percent", and only then`,
    ],
    [
      (plan) => (grading(plan).bands![1]!.minPercent = 10),
      `${at}.bands: One grade must start at 0`,
    ],
    [
      (plan) => (grading(plan).bands![1]!.label = 'Complete'),
      `${at}.bands: Two grades have the same label`,
    ],
  ];
  for (const [change, expected] of cases) {
    assert.ok(
      review(change).problems.includes(expected),
      `${expected} is missing from ${JSON.stringify(review(change).problems)}`,
    );
  }
  // Total points uses no weights.
  assert.deepEqual(
    review((plan) => (grading(plan).method = 'total_points')).problems,
    [0, 1].map(
      (index) =>
        `${at}.categories.${index}.weight: Only weighted_categories uses weights`,
    ),
  );
});

void test('warns about work that a weighted course would leave out', () => {
  assert.deepEqual(
    review((plan) => delete task(plan).gradeCategory),
    {
      problems: [],
      warnings: [
        'lessons.1: household-plan counts in no grading category of course air-quality-basics',
      ],
    },
  );
  // Practice counts nowhere, so it needs no category.
  assert.deepEqual(
    review((plan) => {
      quiz(plan).purpose = 'formative';
      delete grading(plan).categories![0]!.kinds;
    }).warnings,
    [],
  );
});

void test('a revision keeps assignments and replaces only a changed quiz', () => {
  const compiled = (plan: CurriculumPlan) => {
    const [course] = compileCurriculumScaffold(plan, ORGANIZATION).candidates;
    const [read, plan2] = course!.units[0]!.lessons;
    return {
      bank: course!.itemBank?.id,
      quiz: read!.assessments![0]!,
      assignment: plan2!.assignments![0]!,
    };
  };
  const first = compiled(examplePlan());
  const next = examplePlan();
  next.revision = 2;
  next.lessons[0]!.title = 'Read the index';
  task(next).instructions = 'Write the plan for your home.';
  const second = compiled(next);
  assert.equal(second.assignment.id, first.assignment.id);
  assert.deepEqual(second.quiz, first.quiz);
  assert.equal(second.bank, first.bank);

  next.revision = 3;
  asked(next, 'numeric').points = 3;
  const third = compiled(next);
  assert.equal(third.bank, first.bank);
  assert.notEqual(
    third.quiz.assessmentVersionId,
    first.quiz.assessmentVersionId,
  );
  assert.equal(third.quiz.points, 11);
  // The four questions that did not change are the same records.
  assert.deepEqual(
    third.quiz.items.map(
      (item, index) =>
        item.itemVersionId === first.quiz.items[index]!.itemVersionId,
    ),
    [false, true, true, true, true],
  );
});

void test('courses that share a lesson share its work', () => {
  const [one, two] = compileCurriculumScaffold(
    twoCoursePlan(),
    ORGANIZATION,
  ).candidates;
  // A class that teaches both is given the assignment once.
  assert.deepEqual(
    two!.units[0]!.lessons[0]!.assignments,
    one!.units[0]!.lessons[1]!.assignments,
  );
  // Only a course that plans a quiz needs a question bank.
  assert.ok(one!.itemBank);
  assert.equal(two!.itemBank, undefined);
});
