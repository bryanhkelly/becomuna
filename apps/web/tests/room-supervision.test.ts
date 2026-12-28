import assert from 'node:assert/strict';
import test from 'node:test';
import {
  roomSupervisionStatus,
  type RoomSupervisionPlacement,
} from '../src/lib/room-supervision.js';

const placement: RoomSupervisionPlacement = {
  assignmentId: 'a',
  operationId: 'o',
  operationName: 'Day program',
  approved: false,
  approvedUntil: null,
  approvedBy: null,
  clearance: null,
  blocker: null,
  clearances: [],
};
const read = (change: Partial<RoomSupervisionPlacement>) =>
  roomSupervisionStatus({ ...placement, ...change }, (value) => value);

void test('room supervision says what is missing before approval', () => {
  assert.deepEqual(read({}), {
    label: 'Not approved',
    tone: 'neutral',
    detail: 'Ready to approve.',
  });
  assert.match(read({ blocker: 'self' }).detail, /another manager/);
  assert.match(read({ blocker: 'minor' }).detail, /under 18/);
  assert.match(read({ blocker: 'role' }).detail, /Room facilitator/);
  assert.match(read({ blocker: 'clearance' }).detail, /clearance/);
});

void test('room supervision says who approved it, on what and until when', () => {
  const approved = {
    approved: true,
    approvedUntil: 'June 1',
    approvedBy: 'Sam Lee',
    clearance: 'Background check',
  };
  assert.deepEqual(read(approved), {
    label: 'Approved',
    tone: 'success',
    detail: 'Until June 1 · Approved by Sam Lee · On Background check',
  });
  assert.equal(read({ ...approved, blocker: 'self' }).label, 'Approved');
  const roleless = read({ ...approved, blocker: 'role' });
  assert.equal(roleless.label, 'Role missing');
  assert.match(roleless.detail, /Room facilitator/);
});
