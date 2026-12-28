import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';
import { gzipSync } from 'node:zlib';

/**
 * Compressed (gzip) byte limits for the web build. Raising one is a reviewed
 * change to this file that says why; a smaller import is the first answer.
 */
export const budgets = {
  // Downloaded before any page can show.
  initialJs: 250_000,
  initialCss: 30_000,
  // What opening one lazy part adds, its shared dependencies included.
  lazy: 150_000,
  // Parts whose third-party engine exceeds the lazy limit by itself.
  exceptions: {
    // The live video client, fetched only when someone joins a room.
    'livekit-client.esm': 175_000,
  },
};

/** The files that loading these entries downloads, static imports included. */
function filesFrom(manifest, keys) {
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
  keys.forEach(visit);
  return files;
}

export function initialFiles(manifest) {
  const entries = Object.keys(manifest).filter((key) => manifest[key].isEntry);
  assert.ok(entries.length > 0, 'No application entry found');
  return filesFrom(manifest, entries);
}

/** Measures the build: the first download, then what each lazy part adds. */
export function measure(manifest, sizeOf) {
  const initial = initialFiles(manifest);
  const total = (files, extension) =>
    [...files]
      .filter((file) => file.endsWith(extension))
      .reduce((sum, file) => sum + sizeOf(file), 0);
  const lazy = Object.entries(manifest)
    .filter(([, item]) => item.isDynamicEntry && !initial.has(item.file))
    .map(([key, item]) => {
      const added = [...filesFrom(manifest, [key])].filter(
        (file) => !initial.has(file),
      );
      return {
        name: item.name ?? key,
        gzipBytes: total(added, '.js') + total(added, '.css'),
      };
    })
    .sort((a, b) => b.gzipBytes - a.gzipBytes);
  return {
    initialJs: total(initial, '.js'),
    initialCss: total(initial, '.css'),
    lazy,
  };
}

/** One sentence for each limit the build exceeds. */
export function overBudget(measured, limits = budgets) {
  const checks = [
    ['initial JavaScript', measured.initialJs, limits.initialJs],
    ['initial CSS', measured.initialCss, limits.initialCss],
    ...measured.lazy.map(({ name, gzipBytes }) => [
      name,
      gzipBytes,
      limits.exceptions[name] ?? limits.lazy,
    ]),
  ];
  const over = checks
    .filter(([, bytes, limit]) => bytes > limit)
    .map(([name, bytes, limit]) => `${name}: ${bytes} bytes, limit ${limit}`);
  const names = new Set(measured.lazy.map((item) => item.name));
  const stale = Object.keys(limits.exceptions)
    .filter((name) => !names.has(name))
    .map((name) => `${name}: has a limit of its own but is not in the build`);
  return [...over, ...stale];
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const dir = fileURLToPath(new URL('../apps/web/dist/', import.meta.url));
  const manifest = JSON.parse(
    readFileSync(join(dir, 'bundle-manifest.json'), 'utf8'),
  );
  const measured = measure(
    manifest,
    (file) => gzipSync(readFileSync(join(dir, file))).length,
  );
  process.stdout.write(JSON.stringify({ budgets, measured }, null, 2) + '\n');
  const problems = overBudget(measured);
  for (const problem of problems) {
    process.stderr.write('Over budget: ' + problem + '\n');
  }
  if (problems.length > 0) process.exitCode = 1;
}
