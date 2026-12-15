import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  reconcileGenerationBudget,
  reserveGenerationBudget,
  type GenerationBudget,
} from '../src/modules/ai/generation-budget.js';
import type { GenerationExecution } from '../src/modules/ai/generation-execution.js';

const budget: GenerationBudget = {
  limitMicros: 100,
  committedMicros: 20,
  reservedMicros: 0,
  revision: 0,
};

const execution: GenerationExecution = {
  operationKey: 'fixture',
  requestDigest: 'a'.repeat(64),
  configurationRevision: 'fixture-v1',
  currency: 'USD',
  reservedMicros: 50,
  state: 'submitted',
  revision: 1,
  actualMicros: null,
};

void test('reservations are bounded and stale budget revisions fail', () => {
  const reserved = reserveGenerationBudget(budget, 0, 50);
  assert.ok(reserved);
  assert.equal(reserved.reservedMicros, 50);
  assert.equal(reserveGenerationBudget(reserved, 0, 20), null);
  assert.equal(reserveGenerationBudget(reserved, 1, 31), null);
  assert.equal(reserveGenerationBudget(reserved, 1, -1), null);
  assert.equal(reserveGenerationBudget(reserved, 1, 30)?.reservedMicros, 80);
});

void test('uncertainty retains the reservation; overage blocks new work', () => {
  const reserved = reserveGenerationBudget(budget, 0, 50);
  assert.ok(reserved);
  const uncertain = reconcileGenerationBudget(reserved, 1, execution, 1, {
    kind: 'uncertain',
  });
  assert.ok(uncertain);
  assert.equal(uncertain.budget.reservedMicros, 50);
  const settled = reconcileGenerationBudget(
    uncertain.budget,
    1,
    uncertain.execution,
    2,
    { kind: 'settle', actualMicros: 90 },
  );
  assert.ok(settled);
  assert.equal(settled.budget.committedMicros, 110);
  assert.equal(settled.budget.reservedMicros, 0);
  assert.equal(reserveGenerationBudget(settled.budget, 2, 1), null);
  assert.equal(
    reconcileGenerationBudget(settled.budget, 2, settled.execution, 3, {
      kind: 'settle',
      actualMicros: 90,
    }),
    null,
  );
});
