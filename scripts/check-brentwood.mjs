import console from 'node:console';
import process from 'node:process';
import { URL } from 'node:url';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { pageCompositionFailures } from './page-compositions.mjs';

const root = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root));
const json = (path) => JSON.parse(read(path));
const failures = [];
const fail = (message) => failures.push(message);
const vendor = 'apps/web/vendor/';
const pin = json(vendor + 'approved-baseline.json');
const provenance = json(vendor + 'provenance.json');
const bytes = read(vendor + pin.filename);
const sha256 = createHash('sha256').update(bytes).digest('hex');
const integrity =
  'sha512-' + createHash('sha512').update(bytes).digest('base64');
for (const key of [
  'sourceRevision',
  'sha256',
  'integrity',
  'ciRunId',
  'filename',
]) {
  if (provenance[key] !== pin[key])
    fail('Brentwood provenance mismatch: ' + key);
}
if (provenance.sourceClean !== true) fail('Brentwood source must be clean');
if (sha256 !== pin.sha256 || integrity !== pin.integrity)
  fail('Brentwood archive digest does not match approved baseline');
if (
  read(vendor + 'SHA256SUMS')
    .toString()
    .trim() !==
  pin.sha256 + '  ' + pin.filename
)
  fail('Brentwood checksum manifest mismatch');
const dependency = 'file:vendor/' + pin.filename;
const manifest = json('apps/web/package.json');
const lock = json('package-lock.json');
if (
  manifest.dependencies['@becomuna/brentwood'] !== dependency ||
  lock.packages['apps/web'].dependencies['@becomuna/brentwood'] !==
    dependency ||
  lock.packages['node_modules/@becomuna/brentwood'].integrity !==
    pin.integrity ||
  lock.packages['node_modules/@becomuna/brentwood'].resolved !==
    'file:apps/web/vendor/' + pin.filename
) {
  fail(
    'Brentwood package manifest or lockfile does not match approved archive',
  );
}

const layout = new Set([
  'display',
  'grid',
  'gap',
  'row-gap',
  'column-gap',
  'grid-template-columns',
  'grid-template-rows',
  'grid-column',
  'grid-row',
  'grid-auto-flow',
  'flex',
  'flex-wrap',
  'flex-direction',
  'flex-grow',
  'flex-shrink',
  'flex-basis',
  'align-items',
  'align-self',
  'justify-content',
  'justify-items',
  'justify-self',
  'min-width',
  'max-width',
  'width',
  'min-height',
  'max-height',
  'height',
  'margin',
  'margin-top',
  'margin-right',
  'margin-bottom',
  'margin-left',
  'margin-block',
  'margin-inline',
  'padding',
  'padding-top',
  'padding-right',
  'padding-bottom',
  'padding-left',
  'padding-block',
  'padding-inline',
  'overflow',
  'overflow-x',
  'overflow-y',
  'overflow-wrap',
  'white-space',
  'box-sizing',
  'resize',
  'list-style',
  'position',
  'top',
  'right',
  'bottom',
  'left',
  'z-index',
  'transform',
  'text-align',
]);
function walk(path) {
  return readdirSync(new URL(path + '/', root), {
    withFileTypes: true,
  }).flatMap((entry) =>
    entry.isDirectory()
      ? walk(join(path, entry.name).replaceAll('\\', '/'))
      : [join(path, entry.name).replaceAll('\\', '/')],
  );
}
const localClasses = new Set(
  ['apps/web/src/app.css', 'apps/web/src/styles.css'].flatMap((path) =>
    [
      ...read(path)
        .toString()
        .matchAll(/\.([a-zA-Z][\w-]*)\b/g),
    ].map((match) => match[1]),
  ),
);
// Inspect the approved archive itself, before dependency installation.
function archiveEntry(entry) {
  const tar = gunzipSync(bytes);
  for (let offset = 0; offset + 512 <= tar.length;) {
    const name = tar
      .subarray(offset, offset + 100)
      .toString()
      .split('\0')[0];
    if (!name) break;
    const size = Number.parseInt(
      tar
        .subarray(offset + 124, offset + 136)
        .toString()
        .split('\0')[0]
        .trim(),
      8,
    );
    if (!Number.isSafeInteger(size) || size < 0)
      throw new Error('Invalid Brentwood archive entry');
    if (name === entry)
      return tar.subarray(offset + 512, offset + 512 + size).toString();
    offset += 512 + Math.ceil(size / 512) * 512;
  }
  throw new Error('Approved Brentwood archive is missing ' + entry);
}
const packaged = JSON.parse(archiveEntry('package/package.json'));
const catalog = JSON.parse(archiveEntry('package/dist/catalog.json'));
const pageExports = new Set(
  catalog.exports
    .filter((item) => item.kind === 'value' && /Page$/.test(item.name))
    .map((item) => item.name),
);
const pagesDirectory = 'apps/web/src/pages/';
for (const failure of pageCompositionFailures(
  json('apps/web/page-compositions.json'),
  new Map(
    readdirSync(new URL(pagesDirectory, root))
      .filter((name) => name.endsWith('.tsx'))
      .map((name) => [name, read(pagesDirectory + name).toString()]),
  ),
  pageExports,
))
  fail(failure);
const locked = lock.packages['node_modules/@becomuna/brentwood'];
if (
  packaged.name !== '@becomuna/brentwood' ||
  packaged.name !== provenance.name ||
  packaged.version !== provenance.version ||
  packaged.version !== locked.version ||
  catalog.package !== packaged.name ||
  catalog.version !== packaged.version ||
  pin.filename !== `becomuna-brentwood-${packaged.version}.tgz`
)
  fail('Brentwood package, catalog, provenance and lock version mismatch');
if (
  Object.keys(lock.packages).filter((name) =>
    name.endsWith('node_modules/@becomuna/brentwood'),
  ).length !== 1
)
  fail('Brentwood must have exactly one locked package instance');
const brentwoodClasses = new Set(
  [
    ...archiveEntry('package/dist/styles.css').matchAll(
      /\.([a-zA-Z][\w-]*)\b/g,
    ),
  ].map((match) => match[1]),
);
for (const name of localClasses) {
  if (brentwoodClasses.has(name))
    fail('Application CSS targets Brentwood class: ' + name);
}

for (const path of walk('apps/web/src')) {
  const source = read(path).toString();
  if (/\.(css|scss|sass|less)$/.test(path)) {
    if (!['apps/web/src/app.css', 'apps/web/src/styles.css'].includes(path))
      fail(path + ': unapproved stylesheet');
    const css = source.replace(/\/\*[\s\S]*?\*\//g, '');
    for (const rule of css.matchAll(/([^{}]+)\{/g)) {
      const selector = rule[1].trim();
      if (selector.startsWith('@media')) continue;
      for (const part of selector.split(',')) {
        const scoped = part.trim();
        if (scoped !== '#root' && !/^\.[a-zA-Z][\w-]*/.test(scoped))
          fail(path + ': unscoped application selector ' + scoped);
        if (/\b(?:button|input|select|textarea|label)\b/.test(scoped))
          fail(path + ': application selector targets a form primitive');
      }
    }
    if (
      /(?:--[\w-]+\s*:|!important|\[class|\[style|\.bw-|:root|@(?:import|font-face|layer|keyframes))/i.test(
        css,
      )
    )
      fail(path + ': design-system selector, token or cascade override');
    for (const declaration of css.matchAll(
      /(?:\{|;)\s*([\w-]+)\s*:\s*([^;{}]+)/g,
    )) {
      if (!layout.has(declaration[1]))
        fail(path + ': non-layout property ' + declaration[1]);
    }
  } else if (/\.[jt]sx?$/.test(path)) {
    for (const match of source.matchAll(
      /['"](@becomuna\/brentwood\/[^'"]+)['"]/g,
    )) {
      if (
        match[1] !== '@becomuna/brentwood/styles.css' &&
        match[1] !== '@becomuna/brentwood/catalog.json'
      )
        fail(path + ': private Brentwood import');
      if (
        match[1] === '@becomuna/brentwood/styles.css' &&
        path !== 'apps/web/src/main.tsx'
      )
        fail(path + ': duplicate Brentwood stylesheet import');
    }
    if (/<style\b/.test(source)) fail(path + ': embedded stylesheet');
    if (/\bclassName\s*=\s*\{/.test(source))
      fail(path + ': dynamic classes are not permitted');
    for (const match of source.matchAll(/className\s*=\s*["']([^"']+)["']/g)) {
      for (const name of match[1].split(/\s+/)) {
        if (name && !localClasses.has(name))
          fail(path + ': unknown or visual utility class ' + name);
      }
    }
    if (/<(?:button|input|select|textarea)\b/.test(source))
      fail(path + ': use canonical Brentwood form controls');
    if (/\bstyle\s*=\s*\{(?!\s*\{)/.test(source))
      fail(path + ': dynamic inline styles are not permitted');
    if (/\bstyle\s*=\s*["']/.test(source))
      fail(path + ': inline style strings are not permitted');
    if (/\b(?:window|globalThis)\.(?:confirm|alert|prompt)\s*\(/.test(source))
      fail(path + ': use Brentwood ActionDialog instead of browser dialogs');
    if (
      /className\s*=\s*['"][^'"]*\b(?:status-pill|button-link)\b/.test(source)
    )
      fail(
        path +
          ': use Brentwood StatusBadge or Button instead of local primitives',
      );
    for (const style of source.matchAll(
      /style\s*=\s*\{\s*\{([\s\S]*?)\}\s*\}/g,
    )) {
      if (/\.\.\.|\[[^\]]+\]\s*:/.test(style[1]))
        fail(path + ': dynamic inline style properties are not permitted');
      for (const property of style[1].matchAll(/(?:^|,|\n)\s*([\w-]+)\s*:/g)) {
        const cssName = property[1].replace(
          /[A-Z]/g,
          (letter) => '-' + letter.toLowerCase(),
        );
        if (!layout.has(cssName))
          fail(path + ': non-layout inline property ' + cssName);
      }
    }
  }
}
const entry = read('apps/web/src/main.tsx').toString();
if ((entry.match(/@becomuna\/brentwood\/styles\.css/g) ?? []).length !== 1)
  fail('Import Brentwood stylesheet once at application root');
if (failures.length) {
  console.error(failures.join('\n'));
  process.exitCode = 1;
} else {
  console.log(
    'Brentwood approved artifact, package lock, canonical page composition and zero visual override checks passed.',
  );
}
