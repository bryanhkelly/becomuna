import assert from 'node:assert/strict';
import test from 'node:test';
import { groupOfferingsByProgram } from '../src/lib/program-offering-groups.js';
import { recordLink, unroutedRecordKinds } from '../src/lib/record-routes.js';

void test('offerings are grouped by program without losing canonical ordering', () => {
  const offerings = [
    { programId: 'p1', id: 'first' },
    { programId: 'p2', id: 'second' },
    { programId: 'p1', id: 'third' },
  ];
  const result = groupOfferingsByProgram(offerings);
  assert.deepEqual(result.get('p1'), [offerings[0], offerings[2]]);
  assert.deepEqual(result.get('p2'), [offerings[1]]);
  assert.equal(result.get('missing'), undefined);
  assert.equal(offerings.length, 3);
});

void test('program is a canonical record destination', () => {
  assert.deepEqual(recordLink({ kind: 'program', programId: 'p/1' }), {
    href: '/programs/p%2F1',
    label: 'Program',
  });
  assert.deepEqual(unroutedRecordKinds, ['operation', 'network']);
});
