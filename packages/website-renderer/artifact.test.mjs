import './verify-reference-bundle.test.mjs';
import './release.test.mjs';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { test } from 'node:test';
import { fileURLToPath, URL } from 'node:url';

const build = fileURLToPath(new URL('./build.mjs', import.meta.url));
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');

test('renderer distribution reproduces every manifest byte', () => {
  const root = mkdtempSync(join(tmpdir(), 'becomuna-renderer-'));
  try {
    const first = join(root, 'first');
    const second = join(root, 'second');
    for (const output of [first, second]) {
      execFileSync(process.execPath, [build, output]);
    }
    const manifestBytes = readFileSync(join(first, 'manifest.json'));
    assert.deepEqual(
      manifestBytes,
      readFileSync(join(second, 'manifest.json')),
    );
    const manifest = JSON.parse(manifestBytes.toString('utf8'));
    assert.equal(manifest.version, '0.1.0');
    const files = Object.keys(manifest.sha256).sort();
    assert.deepEqual(
      readdirSync(first).sort(),
      [...files, 'manifest.json'].sort(),
    );
    assert.deepEqual(readdirSync(second).sort(), readdirSync(first).sort());
    assert.equal(files.filter((name) => name.endsWith('.html')).length, 8);
    for (const name of files) {
      const original = readFileSync(join(first, name));
      assert.equal(digest(original), manifest.sha256[name]);
      assert.deepEqual(original, readFileSync(join(second, name)));
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
