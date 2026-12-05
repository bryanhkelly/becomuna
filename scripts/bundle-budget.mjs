import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';
import { gzipSync } from 'node:zlib';

export function initialFiles(manifest) {
  const visited = new Set();
  const files = new Set();
  function visit(key) {
    if (visited.has(key)) return;
    visited.add(key);
    const item = manifest[key];
    assert.ok(item, 'Missing static dependency: ' + key);
    files.add(item.file);
    for (const css of item.css ?? []) files.add(css);
    for (const dependency of item.imports ?? []) visit(dependency);
  }
  for (const [key, item] of Object.entries(manifest)) {
    if (item.isEntry) visit(key);
  }
  assert.ok(visited.size > 0, 'No application entry found');
  return files;
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const dir = fileURLToPath(new URL('../apps/web/dist/', import.meta.url));
  const manifest = JSON.parse(
    readFileSync(join(dir, 'bundle-manifest.json'), 'utf8'),
  );
  const initial = initialFiles(manifest);
  const files = new Set(
    Object.values(manifest).flatMap((item) => [item.file, ...(item.css ?? [])]),
  );
  const sizes = [...files]
    .filter((file) => /\.(js|css)$/.test(file))
    .map((file) => ({
      file,
      initial: initial.has(file),
      gzipBytes: gzipSync(readFileSync(join(dir, file))).length,
    }));
  const initialJs = sizes
    .filter((item) => item.initial && item.file.endsWith('.js'))
    .reduce((sum, item) => sum + item.gzipBytes, 0);
  const report = {
    initialJsGzipBytes: initialJs,
    proposedInitialBudgetBytes: 250000,
    proposedRouteBudgetBytes: 150000,
    files: sizes.sort((a, b) => b.gzipBytes - a.gzipBytes),
  };
  process.stdout.write(JSON.stringify(report, null, 2) + '\n');
}
