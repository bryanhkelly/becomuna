import assert from 'node:assert/strict';
import test from 'node:test';
import {
  previewOf,
  uuidBefore,
} from '../src/modules/communications/notification-context.js';

void test('a preview is one line, cut at a word', () => {
  assert.equal(previewOf('  Red\n\nclay '), 'Red clay');
  const long = previewOf('word '.repeat(60));
  assert.ok(long.length <= 141);
  assert.match(long, /word…$/);
});

void test('a keyset page can start exactly at one id', () => {
  assert.equal(
    uuidBefore('10000000-0000-4000-8000-000000000000'),
    '10000000-0000-4000-7fff-ffffffffffff',
  );
  assert.equal(
    uuidBefore('00000000-0000-4000-8000-000000000001'),
    '00000000-0000-4000-8000-000000000000',
  );
});
