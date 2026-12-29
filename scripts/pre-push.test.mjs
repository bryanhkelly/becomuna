import assert from 'node:assert/strict';
import test from 'node:test';
import { lintPlan } from './pre-push.mjs';

const present = () => true;

void test('only changed code that still exists is linted', () => {
  assert.deepEqual(
    lintPlan(
      ['apps/web/src/main.tsx', 'docs/README.md', 'scripts/gone.mjs'],
      (file) => file !== 'scripts/gone.mjs',
    ),
    { all: false, files: ['apps/web/src/main.tsx'] },
  );
  assert.deepEqual(lintPlan(['docs/README.md'], present), {
    all: false,
    files: [],
  });
});

void test('a change to how files are linted lints everything', () => {
  for (const file of [
    'eslint.config.mjs',
    'package-lock.json',
    'apps/web/tsconfig.json',
    'tsconfig.base.json',
    '.prettierrc.json',
    'packages/sdk/package.json',
  ])
    assert.deepEqual(lintPlan([file], present), { all: true }, file);
});

void test('a very large change lints everything', () => {
  const many = Array.from({ length: 151 }, (_, index) => `src/${index}.ts`);
  assert.deepEqual(lintPlan(many, present), { all: true });
  assert.equal(lintPlan(many.slice(1), present).all, false);
});
