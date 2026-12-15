import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  declaredRoutePaths,
  exampleEnvironmentKeys,
} from './docs-inventory.mjs';

test('inventory reports literal routes and does not guess dynamic paths', () => {
  const source = `
    const app = <Routes>
      <Route path="/a" element={<A />} />
      <Route path={'/b'} element={<B />} />
      <Route path="/a" />
      <Route path={somePath} />
      <Route index />
      <Other path="/not-a-route" />
    </Routes>;
  `;
  assert.deepEqual(declaredRoutePaths(source), {
    paths: ['/a', '/b'],
    dynamicPathCount: 1,
  });
});

test('environment inventory emits keys only', () => {
  assert.deepEqual(
    exampleEnvironmentKeys(
      'API_SECRET=not-for-output\n# COMMENT=skip\nPORT=1\nPORT=2\n',
    ),
    ['API_SECRET', 'PORT'],
  );
});

test('inventory includes registered workspace routes and counts dynamic entries', () => {
  const shell = '<Route path="/public" />';
  const registry = `
    export const workspaceRoutes = [
      { path: '/workspace', element: <Workspace /> },
      { path: '/workspace/:id', element: <Record /> },
      { path: computedPath, element: <Other /> },
      { path: '/public', element: <Public /> },
    ];
  `;
  assert.deepEqual(declaredRoutePaths(shell, registry), {
    paths: ['/public', '/workspace', '/workspace/:id'],
    dynamicPathCount: 1,
  });
});
