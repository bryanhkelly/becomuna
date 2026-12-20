import assert from 'node:assert/strict';
import test from 'node:test';
import type { QuestionDefinition } from '@becomuna/brentwood';
import {
  authoringIssues,
  emptyLifecycle,
  itemBody,
  itemSignature,
  lifecycleStage,
  pendingQuestions,
  pointsError,
  referenceError,
  withItemReceipt,
  type ItemReceipt,
} from '../src/lib/assessment-authoring.js';
import {
  learnerAssessmentPath,
  reviewReasonError,
  roleAssignmentOptions,
  scoringPath,
} from '../src/lib/assessment-governance.js';

const bank = '00000000-0000-4000-8000-000000001210';
const question: QuestionDefinition = {
  id: 'q1',
  title: ' Which detail supports the claim? ',
  instructions: 'Choose one.',
  answerKey: 'evidence',
  evaluationCriteria: 'Exact choice',
  points: 2,
  response: {
    kind: 'single-choice',
    options: [
      { id: 'evidence', label: 'The cited study' },
      { id: 'opinion', label: 'The headline' },
    ],
  },
};

void test('an item body keeps the scoring key out of the prompt', () => {
  const body = itemBody(question);
  assert.equal(body.kind, 'single_choice');
  assert.equal(body.maxPoints, '2');
  assert.equal(body.prompt.text, 'Which detail supports the claim?');
  assert.deepEqual(
    body.prompt.options?.map((option) => option.id),
    ['evidence', 'opinion'],
  );
  assert.deepEqual(body.scoringKey, {
    answer: 'evidence',
    criteria: 'Exact choice',
  });
  assert.ok(!JSON.stringify(body.prompt).includes('Exact choice'));
  assert.equal(
    itemBody({
      ...question,
      response: { kind: 'matrix', rows: [], columns: [] },
    }).kind,
    'other',
  );
});

void test('authoring is checked before any item command', () => {
  assert.deepEqual(
    authoringIssues('', [{ ...question, title: '', answerKey: '' }]).map(
      (issue) => issue.message,
    ),
    [
      'Enter the item bank reference.',
      'Item 1 needs a prompt.',
      'Item 1 needs a scoring key.',
    ],
  );
  assert.deepEqual(authoringIssues(bank, [question]), []);
  assert.ok(referenceError('not-a-reference'));
  assert.equal(pointsError('1.5'), undefined);
  assert.ok(pointsError('0'));
  assert.ok(pointsError('1.1234567'));
});

void test('an edited question is authored again; an unchanged one is not', () => {
  const receipt: ItemReceipt = {
    questionId: 'q1',
    title: 'x',
    itemId: 'i',
    versionId: 'v',
    maxPoints: '2',
    signature: itemSignature(bank, question),
    state: 'draft',
  };
  assert.deepEqual(pendingQuestions([question], bank, [receipt]), []);
  assert.equal(
    pendingQuestions([{ ...question, answerKey: 'opinion' }], bank, [receipt])
      .length,
    1,
  );
  const replaced = withItemReceipt([receipt], { ...receipt, versionId: 'w' });
  assert.deepEqual(
    replaced.map((item) => item.versionId),
    ['w'],
  );
});

void test('the lifecycle follows the reference stages', () => {
  assert.equal(lifecycleStage(emptyLifecycle), 'none');
  const item = {
    questionId: 'q1',
    title: 'x',
    itemId: 'i',
    versionId: 'v',
    maxPoints: '1',
    signature: '',
    state: 'draft' as const,
  };
  assert.equal(lifecycleStage({ ...emptyLifecycle, items: [item] }), 'item');
  const published = [{ ...item, state: 'published' as const }];
  assert.equal(
    lifecycleStage({ ...emptyLifecycle, items: published }),
    'itemPublished',
  );
  const form = { assessmentId: 'a', versionId: 'f', title: 'T' };
  assert.equal(
    lifecycleStage({ ...emptyLifecycle, form: { ...form, state: 'draft' } }),
    'form',
  );
  assert.equal(
    lifecycleStage({
      ...emptyLifecycle,
      form: { ...form, state: 'published' },
      administration: {
        administrationId: 'ad',
        assessmentVersionId: 'f',
        title: 'T',
        purpose: 'assessed',
        requiresAccessGrant: true,
        requiresResultReview: true,
        state: 'open',
      },
    }),
    'open',
  );
});

void test('returning or rejecting a result needs a reason', () => {
  assert.equal(reviewReasonError('accepted', ''), undefined);
  assert.ok(reviewReasonError('returned', ' '));
  assert.equal(reviewReasonError('rejected', 'Scores incomplete'), undefined);
});

void test('responsibilities are offered by name, only while active', () => {
  const rows = [
    {
      assignmentId: 'r1',
      personId: 'p1',
      givenName: 'Jordan',
      familyName: 'Williams',
      roleCode: 'class_grader',
      scopeKind: 'class',
      state: 'active',
    },
    {
      assignmentId: 'r2',
      personId: 'p2',
      givenName: 'Alex',
      familyName: 'Morgan',
      roleCode: 'teacher',
      scopeKind: 'site',
      state: 'revoked',
    },
  ];
  assert.deepEqual(roleAssignmentOptions(rows), [
    {
      value: 'r1',
      personId: 'p1',
      label: 'Jordan Williams · Class grader · Class scope',
    },
  ]);
  assert.deepEqual(roleAssignmentOptions(rows, 'p2'), []);
});

void test('assessment links open existing Class and scoring views', () => {
  assert.equal(
    learnerAssessmentPath('c1', 'ad1'),
    '/learning/classes/c1?view=assessment&administration=ad1',
  );
  assert.equal(scoringPath('s1', 'c1'), '/assessment-scoring/s1?classId=c1');
});
