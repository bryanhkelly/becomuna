import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { matchRoutes } from 'react-router-dom';
import ts from 'typescript';

// Read the actual literal registry without evaluating its production API
// configuration or importing lazy page dependencies into this unit test.
const source = readFileSync(
  new URL('../src/workspace-routes.tsx', import.meta.url),
  'utf8',
);
const ast = ts.createSourceFile(
  'workspace-routes.tsx',
  source,
  ts.ScriptTarget.Latest,
  true,
  ts.ScriptKind.TSX,
);
const declaration = ast.statements
  .filter(ts.isVariableStatement)
  .flatMap((statement) => [...statement.declarationList.declarations])
  .find((item) => item.name.getText(ast) === 'workspaceRoutes');
assert.ok(declaration?.initializer);
assert.ok(ts.isArrayLiteralExpression(declaration.initializer));
const workspaceRoutes = declaration.initializer.elements.map((entry) => {
  assert.ok(ts.isObjectLiteralExpression(entry));
  const fields = entry.properties.filter(ts.isPropertyAssignment);
  const path = fields.find((field) => field.name.getText(ast) === 'path');
  const experience = fields.find(
    (field) => field.name.getText(ast) === 'experience',
  );
  assert.ok(path && ts.isStringLiteral(path.initializer));
  let guard: string | undefined;
  if (experience) {
    assert.ok(ts.isStringLiteral(experience.initializer));
    guard = experience.initializer.text;
  }
  return { path: path.initializer.text, experience: guard };
});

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
    '/organizations/org/sites/site/settings',
    '/organizations/org/settings',
    '/organizations/org/billing/invoice',
    '/calendar/personal/event',
    '/calendar/new',
    '/calendar/appointments/11111111-1111-4111-8111-111111111111',
    '/calendar/events/11111111-1111-4111-8111-111111111111',
  ]) {
    const match = matchRoutes([...workspaceRoutes], location)?.at(-1);
    assert.ok(match && match.route.path !== '*', location);
  }
});
