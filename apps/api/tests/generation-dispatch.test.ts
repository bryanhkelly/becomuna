import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  dispatchGeneration,
  type GenerationDispatchStore,
} from '../src/modules/ai/generation-dispatch.js';
import type { GenerationExecution } from '../src/modules/ai/generation-execution.js';

const claim: GenerationExecution = {
  operationKey: 'fixture',
  requestDigest: 'a'.repeat(64),
  configurationRevision: 'v1',
  currency: 'USD',
  reservedMicros: 100,
  state: 'submitted',
  revision: 1,
  actualMicros: null,
};

void test('dispatch uses a committed claim once and retains uncertainty on receipt failure', async () => {
  let claimed = false;
  let calls = 0;
  let uncertain = 0;
  const store: GenerationDispatchStore = {
    claim() {
      if (claimed) return Promise.resolve(null);
      claimed = true;
      return Promise.resolve(claim);
    },
    markUncertain() {
      uncertain++;
      return Promise.resolve();
    },
    recordReceipt() {
      return Promise.reject(new Error('fixture write failure'));
    },
  };
  const invoke = () => {
    calls++;
    return Promise.resolve({
      operationKey: claim.operationKey,
      requestDigest: claim.requestDigest,
      configurationRevision: claim.configurationRevision,
      artifactDigest: 'b'.repeat(64),
    });
  };
  await assert.rejects(
    dispatchGeneration(store, claim.operationKey, claim.requestDigest, invoke),
    /requires reconciliation/,
  );
  await assert.rejects(
    dispatchGeneration(store, claim.operationKey, claim.requestDigest, invoke),
    /denied/,
  );
  assert.equal(calls, 1);
  assert.equal(uncertain, 1);
});
