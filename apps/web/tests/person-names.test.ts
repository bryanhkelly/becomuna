import assert from 'node:assert/strict';
import test from 'node:test';
import { personHref, personLabel } from '../src/lib/person-record.js';

void test('a known person shows their directory name', () => {
  const names = new Map([['p-1', 'Ada Lovelace']]);
  assert.equal(personLabel(names, 'p-1'), 'Ada Lovelace');
});

void test('an unknown person or a blank name keeps the identifier', () => {
  const names = new Map([['p-2', '']]);
  assert.equal(personLabel(names, 'p-2'), 'p-2');
  assert.equal(personLabel(new Map(), 'p-3'), 'p-3');
});

void test('a name opens the record, then People, then stays text', () => {
  const person = { personId: 'p-1', recordOrganizationId: undefined };
  assert.equal(
    personHref({ ...person, recordOrganizationId: 'org-1', inMyPeople: true }),
    '/organizations/org-1/people/p-1',
  );
  assert.equal(
    personHref({ ...person, inMyPeople: true }),
    '/people?person=p-1',
  );
  assert.equal(personHref({ ...person, inMyPeople: false }), undefined);
});
