import assert from 'node:assert/strict';
import test from 'node:test';
import { readRosterRow } from '../src/lib/attendance-roster-row.js';
import {
  readOperationChoices,
  selectableOperations,
} from '../src/lib/operation-choices.js';

/** Serves `all` in pages, counting the requests. */
function pages<T>(all: T[], size: number) {
  const served = { requests: 0 };
  return {
    served,
    load: (cursor: string | null) => {
      served.requests += 1;
      const at = Number(cursor ?? 0);
      const next = at + size;
      return Promise.resolve({
        items: all.slice(at, next),
        nextCursor: next < all.length ? String(next) : null,
      });
    },
  };
}
const operations = Array.from({ length: 250 }, (_, index) => ({
  id: `operation-${index}`,
  name: `Operation ${index}`,
}));

void test('the switcher offers every operation, past the first page', async () => {
  const source = pages(operations, 99);
  const choices = await readOperationChoices(
    operations.map((item) => item.id),
    source.load,
  );
  assert.deepEqual(choices, { items: operations, complete: true });
  assert.equal(source.served.requests, 3);
});

void test('the switcher offers only what may be selected and stops there', async () => {
  const source = pages(operations, 99);
  const choices = await readOperationChoices(
    ['operation-3', 'operation-120'],
    source.load,
  );
  assert.deepEqual(
    choices.items.map((item) => item.id),
    ['operation-3', 'operation-120'],
  );
  assert.equal(choices.complete, true);
  assert.equal(source.served.requests, 2);
});

void test('a read that fails part way keeps its operations and says so', async () => {
  const source = pages(operations, 99);
  const choices = await readOperationChoices(
    operations.map((item) => item.id),
    (cursor) =>
      cursor ? Promise.reject(new Error('unavailable')) : source.load(cursor),
  );
  assert.equal(choices.items.length, 99);
  assert.equal(choices.complete, false);
});

void test('choosing an operation leaves the others to switch to', () => {
  const organizations = [
    { organizationId: 'one', operationIds: ['a', 'b', 'c'] },
    { organizationId: 'two', operationIds: ['z'] },
  ];
  assert.deepEqual(
    selectableOperations({
      workspace: { organizationId: 'one', operationIds: ['b'] },
      organizations,
    }),
    ['a', 'b', 'c'],
  );
  assert.deepEqual(
    selectableOperations({
      workspace: { organizationId: 'one', operationIds: ['b'] },
      organizations: [{ organizationId: 'one' }],
    }),
    ['b'],
  );
  assert.deepEqual(
    selectableOperations({
      workspace: { organizationId: 'one', operationIds: ['b'] },
    }),
    ['b'],
  );
});

void test('a learner late in a long roster is found with their arrivals', async () => {
  const roster = Array.from({ length: 700 }, (_, index) => ({
    enrollmentId: `enrollment-${index}`,
    presenceIds: [`presence-${index}`],
  }));
  const source = pages(roster, 99);
  assert.deepEqual(await readRosterRow('enrollment-650', source.load), {
    row: roster[650],
    complete: true,
  });
  assert.equal(source.served.requests, 7);
  assert.deepEqual(await readRosterRow('someone-else', source.load), {
    row: undefined,
    complete: true,
  });
});

void test('a roster that cannot be read to its end is not called empty', async () => {
  const read = await readRosterRow('someone', (cursor) =>
    Promise.resolve({
      items: [{ enrollmentId: 'other' }],
      nextCursor: String(Number(cursor ?? 0) + 1),
    }),
  );
  assert.deepEqual(read, { row: undefined, complete: false });
});
