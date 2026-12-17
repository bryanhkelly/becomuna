import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LIMITS,
  createBudget,
  enterNode,
  leaveNode,
} from '../bundle/reference/limits.mjs';

test('depth exhaustion stops traversal before admitting another node', () => {
  const budget = createBudget();
  for (let i = 0; i < LIMITS.maxDepth; i++) enterNode(budget);
  assert.throws(() => enterNode(budget), /max-depth-exceeded/);
  assert.equal(budget.depth, LIMITS.maxDepth);
  assert.equal(budget.nodes, LIMITS.maxDepth);
  assert.deepEqual(budget.errors, ['max-depth-exceeded']);
});

test('node exhaustion stops wide traversal even at shallow depth', () => {
  const budget = createBudget();
  for (let i = 0; i < LIMITS.maxNodes; i++) {
    enterNode(budget);
    leaveNode(budget);
  }
  assert.throws(() => enterNode(budget), /max-nodes-exceeded/);
  assert.equal(budget.nodes, LIMITS.maxNodes);
  assert.equal(budget.depth, 0);
  assert.deepEqual(budget.errors, ['max-nodes-exceeded']);
});

test('limits cannot be mutated by a consumer', () => {
  assert.throws(() => {
    LIMITS.maxDepth = 999;
  }, TypeError);
});
