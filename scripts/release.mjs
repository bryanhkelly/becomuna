import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const dist = join(root, 'apps/web/dist');
const read = (path) => readFileSync(join(root, path), 'utf8');
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const digest = (path) => hash(readFileSync(path));
const git = (...args) =>
  execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();

export function inventory(directory, current = directory) {
  return readdirSync(current, { withFileTypes: true })
    .flatMap((entry) => {
      const path = join(current, entry.name);
      if (entry.isDirectory()) return inventory(directory, path);
      assert.ok(entry.isFile(), 'Unexpected non-file in release artifact');
      const name = relative(directory, path).replaceAll('\\', '/');
      return name === 'release.json' ? [] : [{ name, sha256: digest(path) }];
    })
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

export function verifyInventory(directory, manifest) {
  assert.equal(manifest.schemaVersion, 1);
  assert.match(manifest.revision, /^[a-f0-9]{40}$/);
  assert.deepEqual(inventory(directory), manifest.files);
  assert.ok(manifest.files.some((file) => file.name === 'index.html'));
  assert.ok(manifest.files.some((file) => file.name.endsWith('.js')));
}

function doctor(full) {
  const manifest = JSON.parse(read('package.json'));
  assert.equal(process.versions.node, manifest.engines.node);
  assert.equal(read('.nvmrc').trim(), manifest.engines.node);
  assert.equal(manifest.packageManager, 'npm@' + manifest.engines.npm);
  const npmVersion =
    process.env.npm_config_user_agent?.match(/npm\/([^ ]+)/)?.[1];
  assert.equal(npmVersion, manifest.engines.npm, 'Use the pinned npm version');
  assert.equal(JSON.parse(read('package-lock.json')).lockfileVersion, 3);
  assert.match(git('rev-parse', 'HEAD'), /^[a-f0-9]{40}$/);
  if (full) {
    const python = execFileSync('python', ['--version'], {
      encoding: 'utf8',
    }).trim();
    assert.equal(python, 'Python ' + read('.python-version').trim());
  }
  process.stdout.write('Repository runtime and lockfile verified.\n');
}

function provenance() {
  return {
    revision: git('rev-parse', 'HEAD'),
    clean: git('status', '--porcelain') === '',
    contractSha256: digest(
      join(root, 'packages/contracts/openapi/openapi.json'),
    ),
    lockSha256: digest(join(root, 'package-lock.json')),
  };
}

function writeManifest() {
  const manifest = {
    schemaVersion: 1,
    ...provenance(),
    files: inventory(dist),
  };
  verifyInventory(dist, manifest);
  writeFileSync(
    join(dist, 'release.json'),
    JSON.stringify(manifest, null, 2) + '\n',
  );
}

async function live(base, revision, api) {
  assert.ok(base && revision, 'Provide WEB_URL COMMIT_SHA [API_URL]');
  const url = new URL(base);
  assert.equal(url.protocol, 'https:');
  assert.match(revision, /^[a-f0-9]{40}$/);
  const get = async (path) => {
    const response = await globalThis.fetch(new URL(path, url), {
      cache: 'no-store',
      signal: globalThis.AbortSignal.timeout(15000),
    });
    assert.ok(response.ok, 'Live request failed: ' + path);
    return response;
  };
  const manifest = await (await get('/release.json')).json();
  assert.equal(manifest.schemaVersion, 1);
  assert.equal(manifest.revision, revision);
  assert.equal(manifest.clean, true);
  const index = await (await get('/')).text();
  const nested = await (await get('/auth/callback')).text();
  assert.equal(nested, index, 'SPA fallback differs from index');
  for (const file of manifest.files) {
    if (!file.name.endsWith('.js') && !file.name.endsWith('.css')) continue;
    const bytes = Buffer.from(await (await get('/' + file.name)).arrayBuffer());
    assert.equal(hash(bytes), file.sha256);
  }
  if (api) {
    const endpoint = new URL('/api/v1/health/ready', api);
    assert.equal(endpoint.protocol, 'https:');
    const response = await globalThis.fetch(endpoint, {
      signal: globalThis.AbortSignal.timeout(15000),
    });
    assert.ok(response.ok, 'API readiness failed');
    // An API that reports its revision must be the one being verified.
    const liveness = await globalThis.fetch(
      new URL('/api/v1/health/live', api),
      { signal: globalThis.AbortSignal.timeout(15000) },
    );
    assert.ok(liveness.ok, 'API liveness failed');
    const { revision: apiRevision } = await liveness.json();
    if (apiRevision === undefined) {
      process.stdout.write('API does not report its revision.\n');
    } else {
      assert.equal(apiRevision, revision, 'Live API runs another revision');
    }
    // Readiness alone does not establish that the browser can request a code.
    // A preflight is read-only: never request real recovery codes during deployment.
    const preflight = await globalThis.fetch(
      new URL('/api/v1/auth/email-codes', api),
      {
        method: 'OPTIONS',
        headers: {
          Origin: url.origin,
          'Access-Control-Request-Method': 'POST',
          'Access-Control-Request-Headers': 'content-type',
        },
        signal: globalThis.AbortSignal.timeout(15000),
      },
    );
    assert.ok(preflight.ok, 'Account recovery CORS preflight failed');
    assert.equal(
      preflight.headers.get('access-control-allow-origin'),
      url.origin,
      'API CORS_ORIGINS does not permit the deployed web origin',
    );
    const allowedMethods = preflight.headers
      .get('access-control-allow-methods')
      ?.split(',')
      .map((method) => method.trim().toUpperCase());
    assert.ok(allowedMethods?.includes('POST'), 'Recovery POST is not allowed');
    const allowedHeaders = preflight.headers
      .get('access-control-allow-headers')
      ?.split(',')
      .map((header) => header.trim().toLowerCase());
    assert.ok(
      allowedHeaders?.includes('content-type'),
      'Recovery JSON content type is not allowed',
    );
  }
  process.stdout.write('Live revision, SPA routing and assets verified.\n');
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const [command, ...args] = process.argv.slice(2);
  if (command === 'doctor') doctor(args.includes('--full'));
  else if (command === 'manifest') writeManifest();
  else if (command === 'verify') {
    const manifest = JSON.parse(read('apps/web/dist/release.json'));
    verifyInventory(dist, manifest);
    const expected = provenance();
    for (const key of Object.keys(expected)) {
      assert.equal(manifest[key], expected[key]);
    }
    if (process.env.CI) assert.equal(manifest.clean, true);
  } else if (command === 'live') await live(...args);
  else throw new Error('Unknown release command');
}
