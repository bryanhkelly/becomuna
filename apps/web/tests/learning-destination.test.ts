import assert from 'node:assert/strict';
import test from 'node:test';
import {
  learningDecision,
  learningDestination,
} from '../src/lib/learning-destination.js';

const current = { organizationId: 'north', operationId: 'adult' };
const organizations = [
  { organizationId: 'north', name: 'North campus' },
  { organizationId: 'south', name: 'South campus' },
];
const operations = [{ id: 'adult', name: 'Adult learning' }];
function resolve(search: string) {
  return learningDecision(
    new URLSearchParams(search),
    current,
    organizations,
    operations,
  );
}
void test('discovery and registration preserve the selected workspace without copying unrelated parameters', () => {
  for (const path of ['/discover/course', '/register/class'] as const) {
    const url = new URL(
      learningDestination(path, current),
      'https://example.org',
    );
    assert.equal(url.pathname, path);
    assert.equal(url.search, '?organizationId=north&operationId=adult');
    assert.equal(resolve(url.search).kind, 'ready');
  }
});
void test('switches use session labels and resolve operations only after the institution changes', () => {
  const query = new URLSearchParams(
    'organizationId=south&operationId=evening&name=wrong',
  );
  assert.deepEqual(
    learningDecision(query, current, organizations, operations),
    { kind: 'organization', id: 'south', name: 'South campus' },
  );
  const south = { organizationId: 'south', operationId: '' };
  assert.equal(
    learningDecision(query, south, organizations, operations).kind,
    'unavailable',
  );
  assert.deepEqual(
    learningDecision(query, south, organizations, [
      { id: 'evening', name: 'Evening classes' },
    ]),
    { kind: 'operation', id: 'evening', name: 'Evening classes' },
  );
});
void test('invalid, ambiguous and out-of-scope choices do not open a scoped class', () => {
  for (const search of [
    'operationId=adult',
    'organizationId=',
    'organizationId=north&organizationId=south',
    'organizationId=north&operationId=unknown',
    'organizationId=north&operationId=',
    'organizationId=north&operationId=adult&operationId=adult',
  ]) {
    assert.equal(resolve(search).kind, 'unavailable', search);
  }
});
void test('a person with a workspace can open a program elsewhere', () => {
  assert.equal(resolve('organizationId=unknown').kind, 'ready');
  assert.equal(
    resolve('organizationId=unknown&operationId=evening').kind,
    'ready',
  );
});
void test('old links and participants without staff workspaces retain API-scoped access', () => {
  assert.equal(resolve('').kind, 'ready');
  const participant = { organizationId: '', operationId: '' };
  assert.equal(
    learningDestination('/register/class', participant),
    '/register/class',
  );
  assert.equal(
    learningDecision(
      new URLSearchParams('organizationId=south'),
      participant,
      [],
      [],
    ).kind,
    'ready',
  );
});
