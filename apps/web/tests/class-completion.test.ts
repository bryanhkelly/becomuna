import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  completionPolicySummary,
  missingEvidence,
  type CompletionLearner,
  type CompletionPolicy,
} from '../src/lib/class-completion.js';

const policy: CompletionPolicy = {
  policyId: 'policy',
  code: 'pottery',
  revision: 1,
  requiresCourseCompletion: true,
  minimumVerifiedMinutes: 600,
  requiresFinalGrade: true,
};
const learner = (
  evidence: Partial<NonNullable<CompletionLearner['evidence']>>,
): CompletionLearner => ({
  classEnrollmentId: 'enrollment',
  personId: 'person',
  givenName: 'Ada',
  familyName: 'Learner',
  state: 'active',
  evidence: {
    activityCount: 5,
    completedActivityCount: 5,
    verifiedMinutes: '600',
    finalGradeRecorded: true,
    missing: [],
    ...evidence,
  },
  completion: null,
  reversedAt: null,
  reversalReason: null,
});

void test('a policy is described by what it asks for', () => {
  assert.equal(
    completionPolicySummary(policy),
    'Needs every course activity, 600 verified minutes, a final grade',
  );
  assert.equal(
    completionPolicySummary({
      ...policy,
      requiresCourseCompletion: false,
      minimumVerifiedMinutes: null,
      requiresFinalGrade: false,
    }),
    'No evidence required',
  );
});

void test('missing evidence says how far the learner is', () => {
  assert.deepEqual(missingEvidence(learner({}), policy), []);
  assert.deepEqual(
    missingEvidence(
      learner({
        completedActivityCount: 2,
        verifiedMinutes: '119.500000',
        finalGradeRecorded: false,
        missing: ['activities', 'verified_time', 'final_grade'],
      }),
      policy,
    ),
    ['2 of 5 activities done', '119 of 600 verified minutes', 'no final grade'],
  );
});

void test('a class without activities is not reported as zero of zero', () => {
  assert.deepEqual(
    missingEvidence(
      learner({
        activityCount: 0,
        completedActivityCount: 0,
        missing: ['activities'],
      }),
      policy,
    ),
    ['the class has no course activities'],
  );
});
