import assert from 'node:assert/strict';
import test from 'node:test';
import { admitAiExecution } from '../src/modules/ai/execution-policy.js';
import {
  claimCompositeJob,
  completeCompositeJob,
  failCompositeJob,
  readyCompositeJobs,
  validateCompositeJobs,
  type CompositeAiJob,
} from '../src/modules/ai/composite-jobs.js';

void test('AEF-10 interactive capacity is reserved and tenant/provider/backpressure limits fail closed', () => {
  const job = {
    organizationId: 'org',
    providerId: 'gloo',
    priority: 1,
    deadline: 2000,
  };
  const base = {
    now: 1000,
    backlogLimit: 10,
    backlog: 0,
    interactiveReserved: 2,
    totalActive: 0,
    totalLimit: 5,
    tenantActive: 0,
    tenantLimit: 3,
    providerActive: 0,
    providerLimit: 4,
  };
  assert.equal(
    admitAiExecution(
      { ...job, lane: 'background' },
      { ...base, totalActive: 3 },
    ),
    'background_capacity',
  );
  assert.equal(
    admitAiExecution(
      { ...job, lane: 'interactive' },
      { ...base, totalActive: 3 },
    ),
    null,
  );
  assert.equal(
    admitAiExecution({ ...job, lane: 'interactive' }, { ...base, backlog: 10 }),
    'backpressure',
  );
  assert.equal(
    admitAiExecution(
      { ...job, lane: 'interactive' },
      { ...base, tenantActive: 3 },
    ),
    'tenant_capacity',
  );
  assert.equal(
    admitAiExecution(
      { ...job, lane: 'interactive' },
      { ...base, providerActive: 4 },
    ),
    'provider_capacity',
  );
  assert.equal(
    admitAiExecution({ ...job, lane: 'interactive', deadline: 1000 }, base),
    'deadline_exceeded',
  );
});

void test('AEF-11 dependencies, parallel readiness, stale leases and failed-child resume preserve accepted siblings', () => {
  const jobs: CompositeAiJob[] = [
    {
      id: 'source',
      dependsOn: [],
      state: 'accepted',
      leaseGeneration: 1,
      attempts: 1,
      maximumAttempts: 2,
      outputDigest: 'a'.repeat(64),
    },
    {
      id: 'left',
      dependsOn: ['source'],
      state: 'queued',
      leaseGeneration: 0,
      attempts: 0,
      maximumAttempts: 2,
      outputDigest: null,
    },
    {
      id: 'right',
      dependsOn: ['source'],
      state: 'queued',
      leaseGeneration: 0,
      attempts: 0,
      maximumAttempts: 2,
      outputDigest: null,
    },
    {
      id: 'join',
      dependsOn: ['left', 'right'],
      state: 'queued',
      leaseGeneration: 0,
      attempts: 0,
      maximumAttempts: 2,
      outputDigest: null,
    },
  ];
  assert.deepEqual(
    readyCompositeJobs(jobs).map(({ id }) => id),
    ['left', 'right'],
  );
  const left = claimCompositeJob(jobs[1]!, 0)!;
  const right = claimCompositeJob(jobs[2]!, 0)!;
  const accepted = completeCompositeJob(left, 1, 'b'.repeat(64))!;
  assert.equal(completeCompositeJob(left, 0, 'c'.repeat(64)), null);
  const retried = failCompositeJob(right, 1)!;
  const next = [jobs[0]!, accepted, retried, jobs[3]!];
  assert.deepEqual(
    readyCompositeJobs(next).map(({ id }) => id),
    ['right'],
  );
  const rightAccepted = completeCompositeJob(
    claimCompositeJob(retried, 1)!,
    2,
    'd'.repeat(64),
  )!;
  const resumed = [next[0]!, next[1]!, rightAccepted, next[3]!];
  assert.deepEqual(
    readyCompositeJobs(resumed).map(({ id }) => id),
    ['join'],
  );
  assert.equal(resumed[1]!.outputDigest, 'b'.repeat(64));
  assert.throws(
    () =>
      validateCompositeJobs([
        { ...jobs[1]!, id: 'cycle-a', dependsOn: ['cycle-b'] },
        { ...jobs[2]!, id: 'cycle-b', dependsOn: ['cycle-a'] },
      ]),
    /cycle/,
  );
});
