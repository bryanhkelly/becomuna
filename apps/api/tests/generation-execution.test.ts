import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  transitionGenerationExecution,
  type GenerationExecution,
} from '../src/modules/ai/generation-execution.js';

const reservation: GenerationExecution = {
  operationKey: 'synthetic-operation',
  requestDigest: 'a'.repeat(64),
  configurationRevision: 'fixture-v1',
  currency: 'USD',
  reservedMicros: 10000,
  revision: 0,
  state: 'reserved',
  actualMicros: null,
};

void test('submission cannot be cancelled or repeated after uncertainty', () => {
  const submitted = transitionGenerationExecution(reservation, 0, {
    kind: 'submit',
  });
  assert.ok(submitted);
  assert.equal(submitted.state, 'submitted');
  assert.equal(
    transitionGenerationExecution(submitted, 0, { kind: 'uncertain' }),
    null,
  );
  const uncertain = transitionGenerationExecution(submitted, 1, {
    kind: 'uncertain',
  });
  assert.ok(uncertain);
  assert.equal(uncertain.reservedMicros, reservation.reservedMicros);
  assert.equal(uncertain.actualMicros, null);
  assert.equal(
    transitionGenerationExecution(uncertain, 2, { kind: 'submit' }),
    null,
  );
  assert.equal(
    transitionGenerationExecution(uncertain, 2, {
      kind: 'cancel_before_submission',
    }),
    null,
  );
  const settled = transitionGenerationExecution(uncertain, 2, {
    kind: 'settle',
    actualMicros: 12000,
  });
  assert.ok(settled);
  assert.equal(settled.actualMicros, 12000);
  assert.equal(settled.state, 'settled');
  assert.equal(
    transitionGenerationExecution(settled, 3, {
      kind: 'settle',
      actualMicros: 12000,
    }),
    null,
  );
  assert.equal(reservation.state, 'reserved');
});

void test('only an unsubmitted reservation can be cancelled without charge', () => {
  assert.deepEqual(
    transitionGenerationExecution(reservation, 0, {
      kind: 'cancel_before_submission',
    }),
    { ...reservation, state: 'cancelled', actualMicros: 0, revision: 1 },
  );
  assert.equal(
    transitionGenerationExecution(reservation, 0, {
      kind: 'settle',
      actualMicros: 0,
    }),
    null,
  );
  assert.equal(
    transitionGenerationExecution(
      { ...reservation, reservedMicros: -1 },
      0,
      { kind: 'submit' },
    ),
    null,
  );
});
