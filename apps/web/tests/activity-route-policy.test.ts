import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import ts from 'typescript';
import {
  activityRoutePolicies,
  resolveActivityRoute,
} from '../src/lib/activity-route-policy.js';
import { classifyPersonalActivityPage } from '../src/lib/activity-runtime.js';

function routePatterns(file: string, source: string) {
  const result = new Set<string>();
  const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  function visit(node: ts.Node) {
    if (
      file.endsWith('workspace-routes.tsx') &&
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === 'workspaceRoutes'
    ) {
      assert.ok(
        node.initializer && ts.isArrayLiteralExpression(node.initializer),
        'Declare canonical workspace routes in the classified registry',
      );
      for (const entry of node.initializer.elements) {
        assert.ok(
          ts.isObjectLiteralExpression(entry),
          'Declare a static route',
        );
        const path = entry.properties.find(
          (property): property is ts.PropertyAssignment =>
            ts.isPropertyAssignment(property) &&
            ts.isIdentifier(property.name) &&
            property.name.text === 'path',
        );
        assert.ok(
          path && ts.isStringLiteral(path.initializer),
          'Declare a static route',
        );
        result.add(path.initializer.text);
      }
    }
    if (
      (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) &&
      node.tagName.getText(ast) === 'Route'
    ) {
      for (const attribute of node.attributes.properties) {
        if (
          !ts.isJsxAttribute(attribute) ||
          attribute.name.getText(ast) !== 'path'
        ) {
          continue;
        }
        const value = attribute.initializer;
        if (value && ts.isStringLiteral(value)) {
          result.add(value.text);
        } else {
          assert.ok(
            file.endsWith('workspace-routes.tsx') &&
              value?.getText(ast) === '{path}',
            'Dynamic routes must use the classified canonical registry',
          );
        }
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(ast);
  return result;
}

void test('every current and future canonical route has an explicit activity policy', () => {
  const paths = ['app.tsx', 'workspace-routes.tsx'];
  const declared = new Set(
    paths.flatMap((file) => [
      ...routePatterns(
        file,
        readFileSync(new URL('../src/' + file, import.meta.url), 'utf8'),
      ),
    ]),
  );
  assert.deepEqual(
    [...declared].sort(),
    Object.keys(activityRoutePolicies).sort(),
    'Classify new routes and remove retired route entries in the same change',
  );
  // Settings sections deliberately share a privacy-preserving page identity.
  assert.deepEqual(
    activityRoutePolicies['/me/settings/:section'],
    activityRoutePolicies['/me/settings'],
  );
  const personal = Object.entries(activityRoutePolicies)
    .filter(
      ([path, route]) =>
        route.policy === 'personal' && path !== '/me/settings/:section',
    )
    .map(([, route]) => route.pageId);
  assert.equal(new Set(personal).size, personal.length);
});

void test('route matching never returns concrete IDs or sensitive detail', () => {
  assert.deepEqual(resolveActivityRoute('/classes/private-class-id'), {
    policy: 'workspace',
    pageId: 'classes.by-class-id',
  });
  assert.deepEqual(
    resolveActivityRoute('/student-services/safeguarding/case-a/person-b'),
    { policy: 'restricted', pageId: 'restricted.surface' },
  );
  assert.deepEqual(resolveActivityRoute('/go/private-code'), {
    policy: 'public',
    pageId: 'public.go-link',
  });
  assert.equal(
    classifyPersonalActivityPage('/me/settings/activity'),
    'me.activity',
  );
  assert.equal(
    classifyPersonalActivityPage('/me/settings/security'),
    'me.settings',
  );
  assert.equal(
    classifyPersonalActivityPage('/me/settings/anything-private'),
    'me.settings',
  );
  assert.equal(
    classifyPersonalActivityPage('/classes/private-class-id'),
    'classes.by-class-id',
  );
  assert.equal(
    classifyPersonalActivityPage('/organizations/org-a/people/person-b'),
    undefined,
  );
  assert.equal(classifyPersonalActivityPage('/go/private-code'), undefined);
  assert.equal(
    classifyPersonalActivityPage('/student-services/safeguarding'),
    undefined,
  );
  assert.equal(classifyPersonalActivityPage('/unknown'), undefined);
});
