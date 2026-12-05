import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { inventory, verifyInventory } from './release.mjs';

test('release inventory detects missing, modified and unexpected assets', () => {
  const dir = mkdtempSync(join(tmpdir(), 'becomuna-release-'));
  try {
    mkdirSync(join(dir, 'assets'));
    writeFileSync(join(dir, 'index.html'), 'index');
    writeFileSync(join(dir, 'assets/app.js'), 'app');
    const manifest = {
      schemaVersion: 1,
      revision: 'a'.repeat(40),
      files: inventory(dir),
    };
    verifyInventory(dir, manifest);
    writeFileSync(join(dir, 'release.json'), JSON.stringify(manifest));
    verifyInventory(dir, manifest);
    writeFileSync(join(dir, 'assets/app.js'), 'modified');
    assert.throws(() => verifyInventory(dir, manifest));
    writeFileSync(join(dir, 'assets/app.js'), 'app');
    writeFileSync(join(dir, 'extra.js'), 'extra');
    assert.throws(() => verifyInventory(dir, manifest));
    rmSync(join(dir, 'extra.js'));
    rmSync(join(dir, 'assets/app.js'));
    assert.throws(() => verifyInventory(dir, manifest));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
