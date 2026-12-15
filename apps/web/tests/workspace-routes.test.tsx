import assert from 'node:assert/strict';
import test from 'node:test';
import { matchRoutes } from 'react-router-dom';
import { workspaceRoutes } from '../src/workspace-routes.js';

void test('authenticated route catalog has unique paths and a final fallback', () => {
  const paths = workspaceRoutes.map(({ path }) => path);
  assert.equal(new Set(paths).size, paths.length);
  assert.equal(paths.at(-1), '*');
  assert.equal(paths.filter((path) => path === '*').length, 1);
});

void test('workspace route catalog retains representative experience guards', () => {
  for (const [location, experience] of [
    ['/learning/classes/class-id', 'learner'],
    ['/family/classes/class-id/grades', 'family'],
    ['/teaching/gradebook', 'scorer'],
    ['/teaching/classes/class-id/support/person-id', 'instructional'],
    ['/teaching', 'teacher'],
  ] as const) {
    const match = matchRoutes([...workspaceRoutes], location)?.at(-1);
    assert.equal(match?.route.experience, experience);
  }
});

void test('deep links and legacy redirects remain registered', () => {
  for (const location of [
    '/student/courses',
    '/guardian/health',
    '/class/class-id',
    '/organizations/org/operations/op/sites/site/launches/launch',
    '/organizations/org/billing/invoice',
    '/calendar/personal/event',
  ]) {
    const match = matchRoutes([...workspaceRoutes], location)?.at(-1);
    assert.ok(match && match.route.path !== '*', location);
  }
});
