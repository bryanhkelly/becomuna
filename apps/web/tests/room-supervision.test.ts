import assert from 'node:assert/strict';
import test from 'node:test';
import {
  roomSupervisionEndsSoon,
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
    approvedUntil: '2100-06-01',
    approvedBy: 'Sam Lee',
    clearance: 'Background check',
  };
  assert.deepEqual(read(approved), {
    label: 'Approved',
    tone: 'success',
    detail: 'Until 2100-06-01 · Approved by Sam Lee · On Background check',
  });
  assert.equal(read({ ...approved, blocker: 'self' }).label, 'Approved');
  const roleless = read({ ...approved, blocker: 'role' });
  assert.equal(roleless.label, 'Role missing');
  assert.match(roleless.detail, /Room facilitator/);
});

void test('an approval ending within 30 days asks to be renewed', () => {
  const now = Date.parse('2027-01-01T00:00:00Z');
  const until = (approvedUntil: string | null) => ({
    ...placement,
    approved: true,
    approvedUntil,
  });
  assert.equal(roomSupervisionEndsSoon(until(null), now), false);
  assert.equal(
    roomSupervisionEndsSoon(until('2027-03-01T00:00:00Z'), now),
    false,
  );
  const ending = until('2027-01-20T00:00:00Z');
  assert.equal(roomSupervisionEndsSoon(ending, now), true);
  assert.equal(
    roomSupervisionEndsSoon({ ...ending, approved: false }, now),
    false,
  );
  const status = roomSupervisionStatus(ending, (value) => value, now);
  assert.equal(status.label, 'Ends soon');
  assert.match(status.detail, /Renew it/);
  // What stops the renewal is named instead.
  assert.match(
    roomSupervisionStatus(
      { ...ending, blocker: 'clearance' },
      (value) => value,
      now,
    ).detail,
    /current clearance/,
  );
});
