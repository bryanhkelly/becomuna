import assert from 'node:assert/strict';
import test from 'node:test';
import { workRunPosition, type WorkRun } from '../src/lib/work-run.js';

const run = (position: number): WorkRun => ({
  scope: 's',
  position,
  items: [
    '/attendance?excuse=1',
    '/attendance?excuse=2',
    '/enrollments?application=3',
  ].map((href) => ({ id: href, label: href, href })),
});
const at = (address: string) => {
  const [pathname = '', query] = address.split('?');
  return { pathname, search: query ? `?${query}` : '' };
};

void test('the run follows the item on screen, including after Back', () => {
  assert.equal(workRunPosition(run(1), at('/attendance?excuse=2')), 1);
  assert.equal(workRunPosition(run(1), at('/attendance?excuse=1')), 0);
});

void test('the run stays while its item’s page is open, and only there', () => {
  // Closing the application's drawer drops the selection from the address.
  assert.equal(workRunPosition(run(2), at('/enrollments')), 2);
  assert.equal(workRunPosition(run(2), at('/people')), undefined);
  assert.equal(workRunPosition(run(2), at('/work')), undefined);
});
