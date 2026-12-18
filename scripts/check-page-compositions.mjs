import console from 'node:console';
import process from 'node:process';
import { URL } from 'node:url';
import { readFileSync, readdirSync } from 'node:fs';
import { pageCompositionFailures } from './page-compositions.mjs';

// Runs after `npm ci`: it parses page sources with the installed TypeScript and
// reads page exports from the installed archive, which `brentwood:check` has
// already verified against the approved pin.
const root = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');
const catalog = JSON.parse(
  read('node_modules/@becomuna/brentwood/dist/catalog.json'),
);
const pageExports = new Set(
  catalog.exports
    .filter((item) => item.kind === 'value' && /Page$/.test(item.name))
    .map((item) => item.name),
);
const pagesDirectory = 'apps/web/src/pages/';
const failures = pageCompositionFailures(
  JSON.parse(read('apps/web/page-compositions.json')),
  new Map(
    readdirSync(new URL(pagesDirectory, root))
      .filter((name) => name.endsWith('.tsx'))
      .map((name) => [name, read(pagesDirectory + name)]),
  ),
  pageExports,
);
if (failures.length) {
  console.error(failures.map((failure) => '- ' + failure).join('\n'));
  process.exit(1);
}
console.log('Canonical Brentwood page compositions passed.');
