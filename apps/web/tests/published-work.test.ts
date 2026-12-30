import assert from 'node:assert/strict';
import test from 'node:test';
import { commentPlace, withSavedComment } from '../src/lib/comment-text.js';
import {
  editedInstant,
  localDateTimeInput,
} from '../src/lib/personal-calendar.js';

void test('an untouched date keeps its seconds and an edited one moves', () => {
  const due = '2026-03-04T10:20:31.456Z';
  const shown = localDateTimeInput(due);
  assert.equal(editedInstant(shown, due), due);
  assert.equal(editedInstant('', due), null);
  assert.equal(editedInstant('', null), null);
  assert.equal(
    editedInstant('2026-03-05T09:00', due),
    new Date('2026-03-05T09:00').toISOString(),
  );
});

void test('a comment says what it is about', () => {
  const text = (quote: string) =>
    commentPlace({ kind: 'text', start: 0, end: quote.length, quote });
  assert.equal(text('Snow\n fell'), 'On “Snow fell”');
  assert.equal(text('a'.repeat(200)).length, 'On “”'.length + 120);
  assert.equal(
    commentPlace({ kind: 'file', assetId: 'a' }),
    'On the attached file',
  );
  assert.equal(
    commentPlace({ kind: 'file', assetId: 'a', page: 3 }),
    'On page 3 of the attached file',
  );
});

void test('a saved comment is added after what is written', () => {
  assert.equal(withSavedComment(' ', 'Well done'), 'Well done');
  assert.equal(withSavedComment('Good. ', 'Well done'), 'Good.\nWell done');
});
