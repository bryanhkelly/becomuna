import assert from 'node:assert/strict';
import { test } from 'node:test';
import { initialFiles } from './bundle-budget.mjs';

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
