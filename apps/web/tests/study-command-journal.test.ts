import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createStudyJournal } from '../src/lib/study-command-journal.js';

void test('study retry preserves exact event, timestamp and completion identity', () => {
  let next = 0;
  const journal = createStudyJournal(
    () => String(++next),
    () => '2026-12-05T12:00:00Z',
  );
  const start = journal.start('enrollment');
  assert.equal(journal.start('enrollment'), start);
  journal.acceptStart('enrollment');
  assert.notEqual(journal.start('enrollment'), start);
  const attempt = journal.completion('study', 'activity');
  attempt.eventAccepted = true;
  assert.equal(journal.completion('study', 'activity'), attempt);
  assert.equal(journal.completion('study', 'activity').eventAccepted, true);
  assert.notEqual(journal.completion('study', 'other'), attempt);
  journal.end('study');
  assert.notEqual(journal.completion('study', 'activity'), attempt);
});
