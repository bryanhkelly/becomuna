import assert from 'node:assert/strict';
import test from 'node:test';
import {
  transitionMediaJob,
  type MediaJobSnapshot,
} from '../src/modules/files/media-job-lifecycle.js';
import {
  projectRetentionReview,
  type RetentionReviewFacts,
} from '../src/foundation/retention-review.js';

void test('media job contract fences expired workers and bounds retries', () => {
  const queued: MediaJobSnapshot = {
    state: 'queued',
    generation: 0,
    attempts: 0,
    maxAttempts: 2,
    leaseExpiresAt: null,
  };
  const leased = transitionMediaJob(
    queued,
    { kind: 'claim', leaseExpiresAt: 200 },
    0,
    100,
    100,
  );
  assert.ok(leased);
  assert.equal(leased.generation, 1);
  assert.equal(
    transitionMediaJob(leased, { kind: 'finish_verified' }, 1, 150, 100),
    null,
  );
  const processing = transitionMediaJob(leased, { kind: 'start' }, 1, 150, 100);
  assert.ok(processing);
  const verifying = transitionMediaJob(
    processing,
    { kind: 'verify' },
    1,
    160,
    100,
  );
  assert.ok(verifying);
  assert.equal(
    transitionMediaJob(verifying, { kind: 'finish_verified' }, 1, 200, 100),
    null,
  );
  const reclaimed = transitionMediaJob(
    verifying,
    { kind: 'claim', leaseExpiresAt: 300 },
    1,
    200,
    100,
  );
  assert.ok(reclaimed);
  assert.equal(reclaimed.generation, 2);
  assert.equal(
    transitionMediaJob(reclaimed, { kind: 'start' }, 1, 210, 100),
    null,
  );
  const failed = transitionMediaJob(reclaimed, { kind: 'retry' }, 2, 210, 100);
  assert.equal(failed?.state, 'failed');
  assert.equal(
    failed &&
      transitionMediaJob(
        failed,
        { kind: 'claim', leaseExpiresAt: 350 },
        2,
        250,
        100,
      ),
    null,
  );
  assert.equal(queued.state, 'queued');
});

void test('retention review is policy-pinned and never implies deletion', () => {
  const facts: RetentionReviewFacts = {
    policyVersion: 'review-policy-v1',
    triggerAt: 100,
    reviewDueAt: 200,
    holds: 'clear',
    dependencies: 'clear',
  };
  assert.equal(projectRetentionReview(facts, 199), 'retain');
  assert.equal(projectRetentionReview(facts, 200), 'review_due');
  assert.equal(
    projectRetentionReview({ ...facts, holds: 'active' }, 300),
    'hold_blocked',
  );
  assert.equal(
    projectRetentionReview({ ...facts, holds: 'unknown' }, 300),
    'unconfirmed',
  );
  assert.equal(
    projectRetentionReview({ ...facts, policyVersion: null }, 300),
    'policy_missing',
  );
  assert.equal(
    projectRetentionReview({ ...facts, triggerAt: null }, 300),
    'unconfirmed',
  );
  assert.equal(
    projectRetentionReview({ ...facts, dependencies: 'unresolved' }, 300),
    'dependency_blocked',
  );
  assert.equal(
    projectRetentionReview({ ...facts, reviewDueAt: 99 }, 300),
    'unconfirmed',
  );
});
