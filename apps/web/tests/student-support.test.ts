import assert from 'node:assert/strict';
import test from 'node:test';
import { careRecordHref } from '../src/lib/student-care.js';
import {
  actionTransitions,
  canManageSupport,
  canReadSupport,
  learnerSupportPath,
  planGoalFacts,
  planTitle,
  planTransition,
  referralCompletionBlocked,
  referralNextStep,
  referralTransitions,
  supportStateLabel,
} from '../src/lib/student-support.js';

const person = '11111111-1111-4111-8111-111111111111';
const plan = '22222222-2222-4222-8222-222222222222';

void test('referral transitions follow the server lifecycle', () => {
  assert.deepEqual(
    referralTransitions('open').map((item) => item.next),
    ['accepted', 'declined'],
  );
  // Starting support links a plan, so it is not a plain transition.
  assert.deepEqual(referralTransitions('accepted'), []);
  assert.deepEqual(
    referralTransitions('in_progress').map((item) => item.next),
    ['completed'],
  );
  assert.deepEqual(
    referralTransitions('declined').map((item) => item.next),
    ['closed'],
  );
  assert.deepEqual(referralTransitions('closed'), []);
});

void test('a referral completes only after its plan', () => {
  assert.ok(referralCompletionBlocked('active'));
  assert.ok(referralCompletionBlocked(undefined));
  assert.equal(referralCompletionBlocked('completed'), undefined);
  assert.match(referralNextStep('in_progress', 'closed'), /Mark the referral/);
  assert.match(referralNextStep('accepted'), /support plan/);
});

void test('action transitions', () => {
  assert.deepEqual(
    actionTransitions('pending').map((item) => item.next),
    ['in_progress', 'cancelled'],
  );
  assert.deepEqual(
    actionTransitions('in_progress').map((item) => item.next),
    ['completed', 'cancelled'],
  );
  assert.deepEqual(actionTransitions('completed'), []);
});

void test('a plan completes with finished actions and a complete list', () => {
  assert.ok(planTransition('active', { complete: true, states: [] })?.blocked);
  assert.ok(
    planTransition('active', {
      complete: true,
      states: ['completed', 'pending'],
    })?.blocked,
  );
  assert.ok(
    planTransition('active', { complete: false, states: ['completed'] })
      ?.blocked,
  );
  const ready = planTransition('active', {
    complete: true,
    states: ['completed', 'cancelled'],
  });
  assert.equal(ready?.next, 'completed');
  assert.equal(ready?.blocked, undefined);
  assert.equal(
    planTransition('completed', { complete: false, states: [] })?.next,
    'closed',
  );
  assert.equal(
    planTransition('closed', { complete: true, states: [] }),
    undefined,
  );
});

void test('plan goals read as labelled facts', () => {
  const goals = {
    focus: 'Reading',
    goal: 'Read daily',
    proposedReviewAt: '2026-01-01T00:00:00.000Z',
  };
  assert.deepEqual(
    planGoalFacts(goals, () => 'formatted').map((item) => [
      item.label,
      item.value,
    ]),
    [
      ['Focus area', 'Reading'],
      ['Goal', 'Read daily'],
      ['Proposed review', 'formatted'],
    ],
  );
  assert.equal(planTitle(goals), 'Read daily');
  assert.equal(planTitle({}), 'Support plan');
  assert.equal(supportStateLabel('in_progress'), 'In progress');
});

void test('support records open in the learner support', () => {
  assert.equal(
    learnerSupportPath(person, plan),
    `/student-services?section=support&person=${person}&plan=${plan}`,
  );
  assert.equal(
    careRecordHref({ recordType: 'support_plan', recordId: plan }, person, [
      'read_student_support',
    ]),
    learnerSupportPath(person, plan),
  );
  assert.equal(
    careRecordHref({ recordType: 'support_plan', recordId: plan }, person, []),
    undefined,
  );
  assert.equal(
    careRecordHref(
      { recordType: 'safeguarding_case', recordId: plan },
      person,
      ['write_safeguarding'],
    ),
    `/student-services/safeguarding/${plan}/${person}`,
  );
});

void test('support authority', () => {
  assert.equal(canManageSupport(['read_student_support']), false);
  assert.equal(canReadSupport(['read_student_support']), true);
  assert.equal(canReadSupport(['write_student_support']), true);
  assert.equal(canReadSupport(['write_safeguarding']), false);
});
