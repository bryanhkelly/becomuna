import assert from 'node:assert/strict';
import test from 'node:test';
import {
  capabilityIds,
  contractRoutes,
  screenProblems,
  traceOperations,
} from './feature-tracing.mjs';

const web = 'apps/web/src/';
const operations = contractRoutes({
  paths: {
    '/v1/things': {
      get: { operationId: 'listThings', tags: ['One'] },
      post: { operationId: 'addThing', tags: ['One'] },
    },
    '/v1/things/{thingId}': {
      put: { operationId: 'saveThing', tags: ['One'] },
      delete: { operationId: 'dropThing', tags: ['One'] },
    },
  },
});
const shell = {
  [`${web}main.tsx`]: `import { App } from './app.js'; render(<App />);`,
  [`${web}app.tsx`]: `import { lazy } from 'react';
    const Things = lazy(() => import('./pages/things-page.js').then((module) => ({ default: module.ThingsPage })));
    export function App() { return <Things />; }`,
};
const trace = (files) =>
  traceOperations(
    operations,
    new Map(Object.entries({ ...shell, ...files })),
    `${web}main.tsx`,
  );
const pagesOf = (traced, id) =>
  traced.operations.find((item) => item.id === id).pages;

void test('a call is followed through components, helpers and the SDK to its page', () => {
  const traced = trace({
    [`${web}pages/things-page.tsx`]: `import { List } from '../components/list.js';
      export function ThingsPage() { return <List />; }`,
    [`${web}components/list.tsx`]: `import { readThings } from '@becomuna/sdk';
      import { thingsPath } from '../lib/paths.js';
      export function List({ client }) {
        readThings(client);
        return <Row onAdd={() => client.POST(thingsPath, {})} />;
      }
      function Row() { return null; }`,
    [`${web}lib/paths.ts`]: `export const thingsPath = '/v1/things' as const;`,
    'packages/sdk/src/index.ts': `export * from './read.js';`,
    'packages/sdk/src/read.ts': `export function readThings(client) { return client.GET('/v1/things'); }`,
  });
  assert.deepEqual(pagesOf(traced, 'listThings'), ['things-page.tsx']);
  assert.deepEqual(pagesOf(traced, 'addThing'), ['things-page.tsx']);
  assert.deepEqual(pagesOf(traced, 'saveThing'), []);
});

void test('code no page uses, and types, are not callers', () => {
  const traced = trace({
    [`${web}pages/things-page.tsx`]: `import { used, type Kept } from '../lib/things.js';
      import type { forgotten } from '../lib/things.js';
      type Other = typeof forgotten;
      export function ThingsPage() { return used(); }`,
    [`${web}pages/old-page.tsx`]: `export function OldPage({ client }) { client.POST('/v1/things'); }`,
    [`${web}lib/things.ts`]: `export const used = (client) => client.GET('/v1/things');
      export const forgotten = (client) => client.DELETE('/v1/things/{thingId}');`,
  });
  const found = Object.fromEntries(
    traced.operations.map((item) => [
      item.id,
      [item.calls.length, item.unusedCalls.length],
    ]),
  );
  assert.deepEqual(found, {
    listThings: [1, 0],
    addThing: [0, 1],
    saveThing: [0, 0],
    dropThing: [0, 1],
  });
});

void test('paths are read from constants, choices and templates', () => {
  const traced = trace({
    [`${web}pages/things-page.tsx`]: `const base = '/v1/things' as const;
      const paths = { one: \`\${base}/{thingId}\` } as const;
      export function ThingsPage({ client, all }) {
        const path = all ? base : '/v1/things';
        client.GET(path);
        client.PUT(paths.one);
        client.DELETE(\`\${base}/{thingId}\`);
        client.POST(all.path);
        client.POST('/v1/gone');
      }`,
  });
  for (const id of ['listThings', 'saveThing', 'dropThing'])
    assert.deepEqual(pagesOf(traced, id), ['things-page.tsx'], id);
  assert.deepEqual(traced.unread, [`${web}pages/things-page.tsx:8`]);
  assert.deepEqual(traced.unknown, [
    `${web}pages/things-page.tsx:9: POST /v1/gone`,
  ]);
});

void test('the list of operations without a screen only shrinks', () => {
  const traced = {
    operations: [
      { id: 'called', calls: ['a.tsx:1'] },
      { id: 'known', calls: [] },
      { id: 'fresh', calls: [] },
    ],
    unread: [],
    unknown: [],
  };
  const problems = (gaps) =>
    screenProblems(traced, gaps).map((text) => text.split(':')[0]);
  assert.deepEqual(problems({ machine: { One: ['fresh', 'known'] } }), []);
  assert.deepEqual(problems({ machine: { One: ['known'] } }), ['fresh']);
  assert.deepEqual(
    problems({
      'not built yet': { One: ['called', 'fresh', 'gone', 'known'] },
      later: { One: ['known'] },
    }),
    ['later', 'known', 'called', 'gone'],
  );
});

void test('capability ids come from the register by operation', () => {
  const ids = capabilityIds(
    'capability_id,actors,api_operation_reference,status\nCAP-1,"a, b",one;two,done\nCAP-2,c,two,done\n',
  );
  assert.deepEqual(
    [...ids],
    [
      ['one', ['CAP-1']],
      ['two', ['CAP-1', 'CAP-2']],
    ],
  );
});
