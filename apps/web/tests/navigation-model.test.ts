import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { matchPath } from 'react-router-dom';
import {
  destinationDefinitions,
  navigationGroups,
  ownsPath,
  prefixScore,
  shellOwnedRoutes,
  type NavigationContext,
} from '../src/navigation-model.js';

// Registered route patterns, read from the literal registry without
// evaluating page modules.
const registeredPaths = [
  ...readFileSync(
    new URL('../src/workspace-routes.tsx', import.meta.url),
    'utf8',
  ).matchAll(/\bpath:\s*'([^']+)'/g),
].map((match) => match[1] ?? '');

const everything: NavigationContext = {
  organizationId: 'x',
  operationId: 'x',
  personal: true,
  capabilities: ['read_student_support'],
  can: () => true,
  canAny: () => true,
  experience: () => true,
  calendar: true,
};

function samplePath(pattern: string) {
  return pattern.replace(/:[A-Za-z]+/g, 'x').replace(/\*$/, 'x');
}

function owners(pathname: string) {
  return destinationDefinitions
    .filter(
      (destination) =>
        prefixScore(pathname, destination.href(everything)) > 0 ||
        ownsPath(destination, pathname),
    )
    .map((destination) => destination.id);
}

void test('destinations have unique ids and belong to a declared group', () => {
  const ids = destinationDefinitions.map((destination) => destination.id);
  assert.equal(new Set(ids).size, ids.length);
  const groups = new Set(navigationGroups.map((group) => group.id));
  for (const destination of destinationDefinitions)
    assert.ok(groups.has(destination.group), destination.id);
});

void test('every registered route is owned by a destination or by the shell', () => {
  assert.ok(registeredPaths.length > 50);
  const unowned = registeredPaths.filter((pattern) => {
    if (pattern === '*') return false;
    const pathname = samplePath(pattern);
    const shell = shellOwnedRoutes.some((route) =>
      Boolean(matchPath(route, pathname)),
    );
    return !shell && owners(pathname).length === 0;
  });
  assert.deepEqual(unowned, []);
});

void test('shell-owned routes are not also navigation destinations', () => {
  for (const route of shellOwnedRoutes) {
    const pathname = samplePath(route);
    assert.deepEqual(owners(pathname), [], route);
  }
});
