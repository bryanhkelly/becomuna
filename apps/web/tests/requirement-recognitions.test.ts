import assert from 'node:assert/strict';
import test from 'node:test';
import {
  choiceKey,
  choiceLabel,
  recognitionAnswer,
  recognitionDetail,
  type Recognition,
} from '../src/lib/requirement-recognitions.js';

const recognition: Recognition = {
  recognitionId: 'g',
  requirementId: 'r',
  title: 'Budgets',
  state: 'recognized',
  source: 'elsewhere',
  learned: 'Bookkeeping basics',
  where: 'Harbor College',
  finishedOn: '2025-06-01',
  askedOn: '2027-01-19',
  decidedOn: '2027-01-20',
  reason: 'It covers the same work.',
  evidenceSeen: true,
  decidedBy: null,
  endedOn: null,
  endReason: null,
  files: [],
};

void test('a request says where it was learned and what the school answered', () => {
  assert.equal(
    recognitionDetail(recognition),
    'Harbor College · Finished Jun 1, 2025 · Asked Jan 19, 2027',
  );
  assert.deepEqual(recognitionAnswer(recognition), [
    'From the school: It covers the same work.',
    'The school saw the original papers.',
  ]);
  assert.deepEqual(
    recognitionAnswer({
      ...recognition,
      evidenceSeen: false,
      decidedBy: 'Rosa Vega',
      endReason: 'Wrong certificate.',
    }),
    [
      'Rosa Vega: It covers the same work.',
      'Why it no longer counts: Wrong certificate.',
    ],
  );
});

void test('a class and an earlier recognition are told apart', () => {
  const choice = {
    requirementId: 'r',
    classEnrollmentId: 'c',
    recognitionId: null,
    title: 'First Aid',
    program: 'Harbor term',
    finishedOn: '2026-12-01',
  };
  assert.equal(choiceKey(choice), 'class:c');
  assert.equal(
    choiceLabel(choice),
    'First Aid · Harbor term · completed Dec 1, 2026',
  );
  const earlier = { ...choice, classEnrollmentId: null, recognitionId: 'g' };
  assert.equal(choiceKey(earlier), 'recognition:g');
  assert.match(choiceLabel(earlier), /recognized Dec 1, 2026$/);
});
