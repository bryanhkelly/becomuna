import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  hoursEntries,
  hoursProblem,
  startingMinutes,
  type HoursRow,
} from '../src/lib/learning-hours.js';

const row = (change: Partial<HoursRow> = {}): HoursRow => ({
  participantId: 'ana',
  learnerName: 'Ana Reed',
  attendanceId: 'marked',
  attendanceState: 'present',
  proposedMinutes: 60,
  timeId: null,
  minutes: null,
  note: null,
  confirmedBy: null,
  confirmedAt: null,
  waiting: true,
  mayConfirm: true,
  ...change,
});

void test('a present learner is confirmed at the scheduled length', () => {
  assert.equal(hoursProblem([row()], {}), undefined);
  assert.deepEqual(hoursEntries([row()], {}), [
    {
      participantId: 'ana',
      attendanceId: 'marked',
      previousId: null,
      minutes: 60,
    },
  ]);
});

void test('late attendance needs minutes, and a changed time needs a reason', () => {
  const late = row({ attendanceState: 'late', proposedMinutes: null });
  assert.equal(startingMinutes(late), '');
  assert.match(hoursProblem([late], {}) ?? '', /Enter the minutes/);
  assert.equal(
    hoursProblem([late], { ana: { minutes: '45', reason: '' } }),
    undefined,
  );
  assert.match(
    hoursProblem([row()], { ana: { minutes: '45', reason: ' ' } }) ?? '',
    /Say why/,
  );
});

void test('settled rows and a person’s own time are left out', () => {
  const settled = row({ waiting: false, timeId: 'first', minutes: 60 });
  const own = row({ participantId: 'me', mayConfirm: false });
  assert.deepEqual(hoursEntries([settled, own], {}), []);
  assert.match(hoursProblem([settled, own], {}) ?? '', /Nothing/);
});

void test('a learner who was not there cannot be given time', () => {
  const absent = row({
    attendanceState: 'absent',
    proposedMinutes: 0,
    waiting: false,
  });
  assert.match(
    hoursProblem([absent], { ana: { minutes: '30', reason: 'Came' } }) ?? '',
    /was not there/,
  );
});
