import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import test from 'node:test';
import { fileURLToPath, URL } from 'node:url';

const repo = fileURLToPath(new URL('../', import.meta.url));

test('Brentwood gate accepts layout composition and rejects override regressions', () => {
  const fixture = mkdtempSync(join(tmpdir(), 'brentwood-check-'));
  const script = join(fixture, 'scripts/check-brentwood.mjs');
  const src = join(fixture, 'apps/web/src');
  const app = join(src, 'app.tsx');
  const css = join(src, 'app.css');
  const baselineApp = '<div className="local-layout" />;\n';
  const baselineCss = '.local-layout { display: grid; gap: 1rem; }\n';
  function run() {
    return spawnSync(process.execPath, [script], { encoding: 'utf8' });
  }
  function reject(path, content, diagnostic) {
    const original = readFileSync(path);
    try {
      writeFileSync(path, content);
      const result = run();
      assert.equal(result.status, 1, diagnostic);
      assert.ok(
        result.stderr.includes(diagnostic),
        result.stderr || result.stdout,
      );
    } finally {
      writeFileSync(path, original);
    }
  }
  try {
    mkdirSync(join(fixture, 'scripts'), { recursive: true });
    mkdirSync(src, { recursive: true });
    copyFileSync(join(repo, 'scripts/check-brentwood.mjs'), script);
    copyFileSync(
      join(repo, 'scripts/brentwood-verification.mjs'),
      join(fixture, 'scripts/brentwood-verification.mjs'),
    );
    copyFileSync(
      join(repo, 'package-lock.json'),
      join(fixture, 'package-lock.json'),
    );
    copyFileSync(
      join(repo, 'apps/web/package.json'),
      join(fixture, 'apps/web/package.json'),
    );
    cpSync(join(repo, 'apps/web/vendor'), join(fixture, 'apps/web/vendor'), {
      recursive: true,
    });
    writeFileSync(
      join(src, 'main.tsx'),
      "import '@becomuna/brentwood/styles.css';\n",
    );
    writeFileSync(app, baselineApp);
    writeFileSync(css, baselineCss);
    writeFileSync(join(src, 'styles.css'), '');
    const baseline = run();
    assert.equal(baseline.status, 0, baseline.stderr || baseline.stdout);

    const baselinePin = join(fixture, 'apps/web/vendor/approved-baseline.json');
    const unverified = JSON.parse(readFileSync(baselinePin, 'utf8'));
    unverified.ciRunId = null;
    delete unverified.exception;
    reject(baselinePin, JSON.stringify(unverified), 'is not verified');

    reject(css, '.local-layout { color: red; }', 'non-layout property color');
    reject(css, ':root { --brand: red; }', 'cascade override');
    reject(css, 'button { padding: 1rem; }', 'unscoped application selector');
    reject(
      css,
      '.bg-card { display: grid; }',
      'Application CSS targets Brentwood class',
    );
    reject(
      app,
      '<div className="text-sm" />;',
      'unknown or visual utility class',
    );
    reject(app, '<div className={classes} />;', 'dynamic classes');
    reject(app, '<div style={styles} />;', 'dynamic inline styles');
    reject(
      app,
      '<div style={{ color: "red" }} />;',
      'non-layout inline property',
    );
    reject(app, '<button>Save</button>;', 'canonical Brentwood form controls');
    reject(app, 'window.confirm("Proceed?");', 'Brentwood ActionDialog');
    reject(
      app,
      "import '@becomuna/brentwood/dist/index.js';",
      'private Brentwood import',
    );
    reject(
      app,
      "import '@becomuna/brentwood/styles.css';",
      'duplicate Brentwood stylesheet import',
    );
    const lockfile = join(fixture, 'package-lock.json');
    const lock = JSON.parse(readFileSync(lockfile, 'utf8'));
    const entry = lock.packages['node_modules/@becomuna/brentwood'];
    reject(
      lockfile,
      JSON.stringify({
        ...lock,
        packages: {
          ...lock.packages,
          'node_modules/@becomuna/brentwood': { ...entry, version: '9.9.9' },
        },
      }),
      'package, catalog, provenance and lock version mismatch',
    );
    reject(
      lockfile,
      JSON.stringify({
        ...lock,
        packages: {
          ...lock.packages,
          'apps/web/node_modules/@becomuna/brentwood': entry,
        },
      }),
      'exactly one locked package instance',
    );
    const manifest = join(fixture, 'apps/web/vendor/SHA256SUMS');
    reject(manifest, 'not the approved digest\n', 'checksum manifest mismatch');
    assert.equal(run().status, 0);
  } finally {
    rmSync(fixture, { recursive: true, force: true });
  }
});
