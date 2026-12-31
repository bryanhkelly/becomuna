import assert from 'node:assert/strict';
import test from 'node:test';
import {
  dateChosen,
  patternQuery,
  patternSelection,
  type PatternDate,
} from '../src/lib/class-pattern.js';

const clash = (key: string, kind: 'staff' | 'closure') => ({
  key,
  kind,
  personName: null,
  title: null,
  startsAt: null,
  endsAt: null,
  timezone: null,
});
const date = (
  day: string,
  more: Partial<Pick<PatternDate, 'problem' | 'clashes'>> = {},
): PatternDate => ({
  date: day,
  startsAt: `${day}T18:00:00Z`,
  endsAt: `${day}T20:00:00Z`,
  problem: null,
  clashes: [],
  ...more,
});

void test('a pattern is looked up only when it is complete', () => {
  const values = {
    weekdays: [4, 2],
    firstDate: '2027-01-18',
    lastDate: '2027-03-05',
    startTime: '18:00',
    endTime: '20:00',
  };
  assert.equal(patternQuery(values, 'America/Denver')?.weekdays, '2,4');
  for (const change of [
    { weekdays: [] },
    { firstDate: '' },
    { lastDate: '2027-01-17' },
    { endTime: '18:00' },
  ])
    assert.equal(
      patternQuery({ ...values, ...change }, 'America/Denver'),
      undefined,
    );
});

void test('closed days start left out, and only chosen clashes are accepted', () => {
  const free = date('2027-01-19');
  const busy = date('2027-01-21', { clashes: [clash('teacher', 'staff')] });
  const closed = date('2027-01-26', { clashes: [clash('holiday', 'closure')] });
  const taken = date('2027-01-28', { problem: 'already_scheduled' });
  const items = [free, busy, closed, taken];
  assert.deepEqual(patternSelection(items, ''), {
    count: 2,
    skipDates: ['2027-01-26', '2027-01-28'],
    acceptedClashes: ['teacher'],
  });
  assert.deepEqual(
    patternSelection(items, {
      '2027-01-21': false,
      '2027-01-26': true,
      '2027-01-28': true,
    }),
    {
      count: 2,
      skipDates: ['2027-01-21', '2027-01-28'],
      acceptedClashes: ['holiday'],
    },
  );
  assert.equal(dateChosen(taken, { '2027-01-28': true }), false);
});
