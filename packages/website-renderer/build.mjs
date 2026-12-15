import process from 'node:process';
import { URL } from 'node:url';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { renderPage } from './renderer.mjs';
const { packs, fixtures } = JSON.parse(
  readFileSync(new URL('./fixtures.json', import.meta.url), 'utf8'),
);
const out = process.argv[2];
if (!out) throw new Error('Output directory required');
mkdirSync(out, { recursive: true });
const manifest = {};
function emit(name, value) {
  writeFileSync(out + '/' + name, value);
  manifest[name] = createHash('sha256').update(value).digest('hex');
}
for (const name of [
  'schema.json',
  'renderer.mjs',
  'identity.mjs',
  'identity.d.mts',
  'snapshot.mjs',
  'snapshot.d.mts',
  'release.mjs',
  'validate-release.mjs',
  'release.test.mjs',
  'fixtures.json',
  'renderer.test.mjs',
  'build.mjs',
])
  emit(name, readFileSync(new URL('./' + name, import.meta.url)));
for (const fixture of fixtures)
  for (const pack of packs)
    for (const page of fixture.website.pages)
      emit(
        fixture.website.id + '-' + pack.id + '-' + page.id + '.html',
        renderPage({ ...fixture, pack }, page.id),
      );
writeFileSync(
  out + '/manifest.json',
  JSON.stringify({ version: '0.1.0', sha256: manifest }, null, 2) + '\n',
);
