import assert from 'node:assert/strict';
import test from 'node:test';
import {
  courseChangeNextStep,
  requestStatus,
  transferStatus,
} from '../src/lib/request-status.js';

void test('the same answer reads the same whatever the record calls it', () => {
  for (const code of ['deny', 'denied', 'reject', 'rejected', 'declined'])
    assert.deepEqual(requestStatus(code), {
      label: 'Declined',
      tone: 'danger',
    });
  for (const code of ['open', 'requested', 'submitted', 'pending'])
    assert.equal(requestStatus(code).label, 'Waiting for a decision');
  for (const code of ['returned', 'changes_requested'])
    assert.equal(requestStatus(code).label, 'Changes asked for');
  assert.equal(requestStatus(null).label, 'Not decided');
  assert.equal(requestStatus('some_new_state').label, 'Some new state');
});

void test('a class change says who answers next', () => {
  const next = (state: string, guardianState = 'not_required') =>
    courseChangeNextStep({ state, guardianState });
  assert.match(next('open', 'pending') ?? '', /parent or guardian/);
  assert.equal(next('open'), 'The school decides.');
  assert.equal(next('declined'), 'Nothing changes. A new request can be sent.');
});

void test('a records transfer has its own steps', () => {
  assert.equal(transferStatus('open').label, 'Waiting for the school');
  assert.equal(transferStatus('completed').label, 'Sent');
  assert.equal(transferStatus('cancelled').label, 'Cancelled');
});
