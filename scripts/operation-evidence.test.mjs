import assert from 'node:assert/strict';
import test from 'node:test';
import {
  answeredOperations,
  compareGaps,
  contractOperations,
  evidenceGaps,
} from './operation-evidence.mjs';

const operations = contractOperations({
  security: [{ bearerAuth: [] }],
  paths: {
    '/a': {
      get: { operationId: 'readA', tags: ['One'] },
      post: { operationId: 'writeA', tags: ['One'] },
    },
    '/open': { get: { operationId: 'readOpen', tags: ['Two'], security: [] } },
  },
});

test('an operation needs an accepted and a refused request', () => {
  const gaps = evidenceGaps(
    operations,
    answeredOperations(['readA 200', 'readA 403', 'writeA 409', 'writeA 500']),
  );
  assert.deepEqual(gaps, {
    accepted: { One: ['writeA'], Two: ['readOpen'] },
    refused: { One: ['writeA'] },
  });
});

test('known gaps pass, new ones fail and closed ones are named', () => {
  const known = { accepted: { One: ['writeA'] }, refused: { One: ['readA'] } };
  const current = {
    accepted: { One: ['writeA'], Two: ['readOpen'] },
    refused: {},
  };
  assert.deepEqual(compareGaps(known, current), {
    missing: ['readOpen: accepted'],
    closed: ['readA: refused'],
  });
});
