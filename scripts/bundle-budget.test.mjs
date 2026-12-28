import assert from 'node:assert/strict';
import { test } from 'node:test';
import { initialFiles, measure, overBudget } from './bundle-budget.mjs';

test('counts static dependencies once and excludes lazy routes', () => {
  const manifest = {
    entry: {
      isEntry: true,
      file: 'entry.js',
      imports: ['shared', 'other'],
      dynamicImports: ['route'],
      css: ['entry.css'],
    },
    shared: { file: 'shared.js', css: ['entry.css'] },
    other: { file: 'other.js', imports: ['shared'] },
    route: { file: 'route.js' },
  };
  assert.deepEqual([...initialFiles(manifest)].sort(), [
    'entry.css',
    'entry.js',
    'other.js',
    'shared.js',
  ]);
  assert.throws(() => initialFiles({}));
});

test('a lazy part is charged for what it adds, and each limit is enforced', () => {
  const manifest = {
    entry: { isEntry: true, file: 'entry.js', css: ['entry.css'] },
    helper: { file: 'helper.js', imports: ['entry'] },
    page: {
      name: 'page',
      isDynamicEntry: true,
      file: 'page.js',
      css: ['page.css'],
      imports: ['entry', 'helper'],
    },
    video: { name: 'video', isDynamicEntry: true, file: 'video.js' },
  };
  const sizes = {
    'entry.js': 100,
    'entry.css': 10,
    'helper.js': 20,
    'page.js': 5,
    'page.css': 1,
    'video.js': 60,
  };
  const measured = measure(manifest, (file) => sizes[file]);
  assert.deepEqual(measured, {
    initialJs: 100,
    initialCss: 10,
    lazy: [
      { name: 'video', gzipBytes: 60 },
      { name: 'page', gzipBytes: 26 },
    ],
  });
  const limits = {
    initialJs: 100,
    initialCss: 10,
    lazy: 26,
    exceptions: { video: 60 },
  };
  assert.deepEqual(overBudget(measured, limits), []);
  assert.deepEqual(
    overBudget(measured, {
      initialJs: 99,
      initialCss: 9,
      lazy: 25,
      exceptions: { gone: 1 },
    }),
    [
      'initial JavaScript: 100 bytes, limit 99',
      'initial CSS: 10 bytes, limit 9',
      'video: 60 bytes, limit 25',
      'page: 26 bytes, limit 25',
      'gone: has a limit of its own but is not in the build',
    ],
  );
});
