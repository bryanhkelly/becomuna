import assert from 'node:assert/strict';
import test from 'node:test';
import { measureText } from '../src/lib/class-room-measures.js';

const room = {
  learners: 2,
  expected: 8,
  marked: 6,
  present: 3,
  asked: 4,
  answered: 3,
  graded: 1,
  averagePercent: 80,
};

void test('a room says what its numbers count and what is missing', () => {
  assert.deepEqual(measureText(room, true), [
    'Attended: 50% (3 of 6)',
    '2 without attendance recorded',
    'Questions answered by those present: 75% (3 of 4)',
    'Average grade so far: 80% (1 of 2 learners)',
  ]);
});

void test('nothing recorded is not shown as zero', () => {
  assert.deepEqual(
    measureText(
      {
        ...room,
        marked: 0,
        present: 0,
        asked: 0,
        answered: 0,
        graded: 0,
        averagePercent: null,
      },
      true,
    ),
    [
      'Attended: no attendance recorded',
      'No questions were asked',
      'Average grade so far: none you can open',
    ],
  );
  assert.equal(measureText(room, false).length, 3);
});
