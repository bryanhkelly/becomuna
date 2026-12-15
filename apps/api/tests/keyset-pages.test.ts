import assert from 'node:assert/strict';
import test from 'node:test';
import { keysetPages } from '../src/foundation/keyset-pages.js';

void test('keyset traversal rejects a repeated full-page cursor', async () => {
  const load = () => Promise.resolve({ rows: ['same'] });
  const pages = keysetPages(load, (row) => row, 1);
  assert.deepEqual((await pages.next()).value, ['same']);
  await assert.rejects(pages.next(), /cursor did not advance/);
});

void test('keyset traversal ends on a short page', async () => {
  const pages = keysetPages(
    (after) => Promise.resolve({ rows: after ? ['c'] : ['a', 'b'] }),
    (row) => row,
    2,
  );
  const result: string[] = [];
  for await (const page of pages) result.push(...page);
  assert.deepEqual(result, ['a', 'b', 'c']);
});
