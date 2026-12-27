import assert from 'node:assert/strict';
import test from 'node:test';
import {
  learnerAnswersProblem,
  learnerReport,
  toldLimit,
  whatLimit,
  type LearnerAnswers,
} from '../src/lib/learner-safety-report.js';

const now = Date.parse('2026-12-27T12:00:00Z');
const answers = (fields: Partial<LearnerAnswers> = {}): LearnerAnswers => ({
  what: 'Sam pushed me.',
  safe: 'no',
  about: '',
  know: '',
  when: '',
  told: '',
  ...fields,
});

void test('only what happened and being safe are needed', () => {
  assert.equal(learnerAnswersProblem(answers(), now), undefined);
  assert.match(
    learnerAnswersProblem(answers({ what: ' ' }), now) ?? '',
    /what/,
  );
  assert.match(learnerAnswersProblem(answers({ safe: '' }), now) ?? '', /safe/);
  assert.match(
    learnerAnswersProblem(answers({ when: '2027-01-01T10:00' }), now) ?? '',
    /already happened/,
  );
});

void test('a skipped question is recorded as skipped, never guessed', () => {
  const report = learnerReport(answers(), now);
  assert.equal(report.category, 'other');
  assert.equal(report.source, 'unknown');
  assert.equal(report.observedAt, '2026-12-27T12:00:00.000Z');
  assert.equal(report.actionTaken, 'Not answered by the learner.');
  assert.match(report.observation, /^Are you safe right now\? No\n/);
  assert.match(report.observation, /When did it happen\? Not answered/);
});

void test('answers reach the safeguarding team as given', () => {
  const report = learnerReport(
    answers({
      about: 'bullying',
      know: 'me',
      when: '2026-12-26T10:00:00Z',
      told: 'I told my aunt.',
    }),
    now,
  );
  assert.equal(report.category, 'bullying');
  assert.equal(report.source, 'observed');
  assert.equal(report.observedAt, '2026-12-26T10:00:00.000Z');
  assert.equal(report.actionTaken, 'I told my aunt.');
  assert.match(report.observation, /Sam pushed me\./);
  assert.match(report.observation, /It happened to me/);
  assert.doesNotMatch(report.observation, /Not answered/);
});

void test('the longest answers fit the record', () => {
  const report = learnerReport(
    answers({ what: 'a'.repeat(whatLimit), told: 'b'.repeat(toldLimit) }),
    now,
  );
  assert.ok(report.observation.length <= 12_000);
  assert.ok(report.actionTaken.length <= 4_000);
});
