import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chooseLevel, levelForFiles, requestedLevel } from './check-level.mjs';

test('the changed files decide when nobody chose', () => {
  assert.equal(levelForFiles(['docs/README.md', 'AGENTS.md']), 'quick');
  assert.equal(
    levelForFiles(['docs/README.md', 'apps/web/src/a.ts']),
    'standard',
  );
  assert.equal(levelForFiles(['apps/api/src/modules/files/a.ts']), 'standard');
  for (const file of [
    'packages/database/schema/migrations/0319.sql',
    'packages/database/README.md',
    'apps/api/src/foundation/database.ts',
    '.github/workflows/ci.yml',
    'package-lock.json',
  ])
    assert.equal(levelForFiles(['docs/README.md', file]), 'extensive', file);
  assert.equal(levelForFiles([]), 'extensive');
  assert.equal(levelForFiles(undefined), 'extensive');
});

test('a commit may ask for a level on a line of its own', () => {
  assert.equal(
    requestedLevel('Fix it\n\nChecks: quick\nCo-Authored-By: A'),
    'quick',
  );
  assert.equal(requestedLevel('Fix it\n\nchecks: None'), 'none');
  assert.equal(requestedLevel('Explain that Checks: none exists'), undefined);
  assert.equal(requestedLevel('Fix it'), undefined);
  assert.throws(
    () => requestedLevel('Fix it\n\nChecks: fast'),
    /must be one of/,
  );
  assert.throws(() => requestedLevel('Fix it\n\nChecks:'), /must be one of/);
});

test('a choice by hand wins, then the commit, the default and the files', () => {
  const files = ['packages/database/a.sql'];
  const message = 'Fix it\n\nChecks: quick';
  assert.equal(chooseLevel({ manual: 'none', message, files }).level, 'none');
  assert.equal(chooseLevel({ manual: '', message, files }).level, 'quick');
  assert.equal(
    chooseLevel({ message, standing: 'none', files }).level,
    'quick',
  );
  assert.equal(
    chooseLevel({ message: 'Fix it', standing: 'none', files }).level,
    'none',
  );
  assert.equal(chooseLevel({ message: 'Fix it', files }).level, 'extensive');
  assert.throws(() => chooseLevel({ standing: 'fast', files }), /Unknown/);
  assert.throws(() => chooseLevel({ manual: 'fast', files }), /Unknown level/);
});
