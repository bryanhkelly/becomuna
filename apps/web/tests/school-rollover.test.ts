import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  gradeName,
  likelyChoice,
  nextGrade,
  rolloverPlan,
  type RolloverStudent,
} from '../src/lib/school-rollover.js';

const student = (
  enrollmentId: string,
  gradeLevel: string,
  extra: Partial<RolloverStudent> = {},
): RolloverStudent => ({
  enrollmentId,
  learnerId: enrollmentId,
  givenName: enrollmentId,
  familyName: 'Learner',
  studentNumber: enrollmentId,
  programName: 'School',
  gradeLevel,
  alreadyPlaced: false,
  openClasses: 0,
  graduationApproved: false,
  ...extra,
});

void test('the next grade keeps the school’s own way of writing it', () => {
  const cases: [string, string][] = [
    ['PK', 'K'],
    ['TK', 'K'],
    ['Kindergarten', '1'],
    ['5', '6'],
    ['05', '6'],
    ['Grade 9', 'Grade 10'],
    ['1st', '2nd'],
    ['2nd grade', '3rd grade'],
    ['11th', '12th'],
    ['12', ''],
    ['Ungraded', ''],
  ];
  for (const [grade, next] of cases)
    assert.equal(nextGrade(grade), next, grade);
  assert.deepEqual(['5', '1st', 'Grade 5', 'K'].map(gradeName), [
    'Grade 5',
    'Grade 1st',
    'Grade 5',
    'K',
  ]);
  assert.equal(likelyChoice('Grade 12').action, 'graduate');
  assert.equal(likelyChoice('Ungraded').action, 'leave');
});

void test('a student’s own choice comes before their grade’s', () => {
  const plan = rolloverPlan(
    [
      student('ada', '5'),
      student('ben', '5'),
      student('cara', '12'),
      student('dev', '12', { openClasses: 2 }),
      student('eli', 'Ungraded'),
      student('fay', '5', { alreadyPlaced: true }),
    ],
    {},
    { ben: { action: 'retain', to: '' } },
  );
  assert.deepEqual(plan.totals, {
    promote: 1,
    retain: 1,
    graduate: 2,
    leave: 1,
  });
  assert.deepEqual(plan.entries.slice(0, 2), [
    {
      enrollmentId: 'ada',
      gradeLevel: '5',
      action: 'promote',
      toGradeLevel: '6',
    },
    { enrollmentId: 'ben', gradeLevel: '5', action: 'retain' },
  ]);
  assert.deepEqual(
    plan.problems.map(({ student: who, problem }) => [who.givenName, problem]),
    [['dev', 'Finish 2 open classes first.']],
  );
});
