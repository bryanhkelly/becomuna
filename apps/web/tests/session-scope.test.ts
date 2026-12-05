import assert from 'node:assert/strict';
import test from 'node:test';
import {
  namedScope,
  type SessionScopeData,
} from '../src/lib/session-scope.js';

function session(grantId: string): SessionScopeData {
  return {
    actor: { personId: 'actor-1' },
    context: { grantId },
    workspace: { operationId: 'operation-1', siteId: 'site-1' },
  };
}

void test('query scope separates represented sibling grants', () => {
  assert.notEqual(
    namedScope(session('grant-a'), 'organization-1'),
    namedScope(session('grant-b'), 'organization-1'),
  );
});

void test('query scope remains distinct across tenant workspaces', () => {
  assert.notEqual(
    namedScope(session('grant-a'), 'organization-1'),
    namedScope(session('grant-a'), 'organization-2'),
  );
});

void test('query scope follows the selected authorized operation', () => {
  assert.notEqual(
    namedScope(session('grant-a'), 'organization-1', 'operation-1'),
    namedScope(session('grant-a'), 'organization-1', 'operation-2'),
  );
});
