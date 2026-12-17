import test from 'node:test';
import assert from 'node:assert/strict';
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { loadReferenceRegistry } from '../bundle/reference/registry.mjs';

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'wt-registry-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const dir of [
    'templates',
    'brands/presets',
    'fixtures/canonical',
    'compositions/snippets',
  ]) {
    mkdirSync(join(root, dir), { recursive: true });
  }
  const write = (path, data) => {
    const target = join(root, path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, JSON.stringify(data));
  };
  write('registry/manifest.json', { format: 'test', contractVersion: 'test' });
  return { root, write };
}

test('nested snippets are discovered exactly once', (t) => {
  const { root, write } = fixture(t);
  write('compositions/snippets/one.json', { id: 'one', regions: [] });
  assert.equal(loadReferenceRegistry(root).index.compositions.size, 1);
});

for (const [label, first, second] of [
  ['pack', 'templates/a/1/pack.json', 'templates/b/1/pack.json'],
  ['brand', 'brands/presets/a.json', 'brands/presets/b.json'],
  ['website', 'fixtures/canonical/a.json', 'fixtures/canonical/b.json'],
  ['composition', 'compositions/a.json', 'compositions/snippets/b.json'],
]) {
  test(`duplicate ${label} identity fails at discovery`, (t) => {
    const { root, write } = fixture(t);
    write(first, { id: 'duplicate' });
    write(second, { id: 'duplicate' });
    assert.throws(
      () => loadReferenceRegistry(root),
      new RegExp(`Duplicate ${label}: duplicate`),
    );
  });
}

test('duplicate component variant fails at discovery', (t) => {
  const { root, write } = fixture(t);
  write('components/registry.json', {
    components: [
      { component: 'hero', variant: 'auto' },
      { component: 'hero', variant: 'auto' },
    ],
  });
  assert.throws(
    () => loadReferenceRegistry(root),
    /Duplicate component variant: hero\/auto/,
  );
});

test('symlink recursion fails rather than escaping the registry tree', (t) => {
  const { root } = fixture(t);
  symlinkSync(join(root, 'templates'), join(root, 'templates', 'loop'), 'dir');
  assert.throws(
    () => loadReferenceRegistry(root),
    /Registry symlink is not allowed/,
  );
});
