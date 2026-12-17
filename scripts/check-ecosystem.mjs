// Cross-repository integration check for the four-repository ecosystem.
// Read-only. It compares what Becomuna pins and deploys with the source
// repositories it came from, and renders the SHCU drafts with the exact
// renderer Becomuna serves. It never writes to a repository or database.
//
//   node scripts/check-ecosystem.mjs --brentwood DIR --website-templates DIR \
//     --shcu DIR [--database-url URL] [--json FILE] [--strict]
//
// A check whose checkout or database is not given is skipped; --strict makes
// any skipped check a failure. Checkouts must have origin/main fetched. Database access is optional and
// runs one READ ONLY transaction against the migration ledger.
import { execFileSync } from 'node:child_process';
import console from 'node:console';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath, pathToFileURL, URL } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const args = process.argv.slice(2);
const option = (name) => {
  const index = args.indexOf('--' + name);
  return index === -1 ? undefined : args[index + 1];
};
const dirs = {
  brentwood: option('brentwood'),
  websiteTemplates: option('website-templates'),
  shcu: option('shcu'),
};
const databaseUrl = option('database-url');
const strict = args.includes('--strict');
const results = [];
const record = (area, check, status, detail) =>
  results.push({ area, check, status, detail });
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const git = (dir, ...rest) =>
  execFileSync('git', ['-C', dir, ...rest], { encoding: 'utf8' }).trim();
const isAncestor = (dir, revision, target = 'origin/main') => {
  try {
    execFileSync('git', [
      '-C',
      dir,
      'merge-base',
      '--is-ancestor',
      revision,
      target,
    ]);
    return true;
  } catch {
    return false;
  }
};
const known = (dir, revision) => {
  try {
    git(dir, 'cat-file', '-e', revision + '^{commit}');
    return true;
  } catch {
    return false;
  }
};
const skip = (area, flag) =>
  record(area, 'checkout', 'skipped', 'pass --' + flag + ' DIR');

// Brentwood: the vendored archive Becomuna installs, against its provenance
// and the Brentwood main history it claims to come from.
{
  const vendor = resolve(root, 'apps/web/vendor');
  const provenance = JSON.parse(
    readFileSync(resolve(vendor, 'provenance.json'), 'utf8'),
  );
  const approved = JSON.parse(
    readFileSync(resolve(vendor, 'approved-baseline.json'), 'utf8'),
  );
  const archive = readFileSync(resolve(vendor, provenance.filename));
  const actual = sha256(archive);
  record(
    'brentwood',
    'pinned archive digest',
    actual === provenance.sha256 &&
      actual === approved.sha256 &&
      provenance.sourceRevision === approved.sourceRevision
      ? 'pass'
      : 'fail',
    `${provenance.filename} ${actual}; provenance ${provenance.sha256}; approved ${approved.sha256}`,
  );
  const packaged = JSON.parse(
    execFileSync(
      'tar',
      ['-xzOf', resolve(vendor, provenance.filename), 'package/package.json'],
      { encoding: 'utf8' },
    ),
  );
  record(
    'brentwood',
    'pinned archive version',
    packaged.version === provenance.version ? 'pass' : 'fail',
    `archive ${packaged.version}; provenance ${provenance.version}`,
  );
  if (!dirs.brentwood) skip('brentwood', 'brentwood');
  else if (!known(dirs.brentwood, provenance.sourceRevision))
    record(
      'brentwood',
      'pinned source on main',
      'fail',
      `${provenance.sourceRevision} is not in the Brentwood checkout`,
    );
  else {
    const onMain = isAncestor(dirs.brentwood, provenance.sourceRevision);
    const behind = onMain
      ? Number(
          git(
            dirs.brentwood,
            'rev-list',
            '--count',
            provenance.sourceRevision + '..origin/main',
          ),
        )
      : null;
    record(
      'brentwood',
      'pinned source on main',
      onMain ? 'pass' : 'fail',
      onMain
        ? `${provenance.sourceRevision.slice(0, 8)} is on main; main ${git(dirs.brentwood, 'rev-parse', '--short=8', 'origin/main')} is ${behind} commits ahead`
        : `${provenance.sourceRevision} is not on Brentwood main`,
    );
  }
}

// Website renderer: the bundle Becomuna serves, the upstream source it was
// imported from, and the trust identity the database enforces for installs.
const renderer = await import(
  pathToFileURL(resolve(root, 'packages/website-renderer/site-renderer.mjs'))
    .href
);
{
  const { verifyReferenceBundle } = await import(
    pathToFileURL(
      resolve(root, 'packages/website-renderer/verify-reference-bundle.mjs'),
    ).href
  );
  try {
    verifyReferenceBundle(
      renderer.bundleRoot,
      renderer.bundleManifestPath,
      renderer.bundleManifestSha256,
    );
    record(
      'website-renderer',
      'bundle bytes',
      'pass',
      `manifest ${renderer.bundleManifestSha256}`,
    );
  } catch (error) {
    record('website-renderer', 'bundle bytes', 'fail', error.message);
  }
  // The latest forward migration that defines the trust function is the one
  // the database enforces; later migrations may redefine it.
  const forwardDir = resolve(root, 'packages/database/schema/forward');
  const trustFile = readdirSync(forwardDir)
    .filter((name) => name.endsWith('.sql'))
    .sort()
    .filter((name) =>
      readFileSync(resolve(forwardDir, name), 'utf8').includes(
        'FUNCTION becomuna_auth.ws06_trusted_template_release(',
      ),
    )
    .at(-1);
  const trust = trustFile
    ? readFileSync(resolve(forwardDir, trustFile), 'utf8')
    : '';
  const identity = [
    renderer.bundleReleaseId,
    renderer.siteRendererVersion,
    renderer.bundleSourceRevision,
    renderer.bundleManifestSha256,
  ];
  const missing = identity.filter((value) => !trust.includes(`'${value}'`));
  record(
    'website-renderer',
    'database install trust matches renderer pin',
    missing.length ? 'fail' : 'pass',
    !trustFile
      ? 'no forward migration defines ws06_trusted_template_release'
      : missing.length
        ? `${trustFile} ws06_trusted_template_release lacks ${missing.join(', ')}`
        : `${trustFile} ${identity.join(' ')}`,
  );
  if (!dirs.websiteTemplates) skip('website-renderer', 'website-templates');
  else {
    const revision = renderer.bundleSourceRevision;
    const present = known(dirs.websiteTemplates, revision);
    const onMain = present && isAncestor(dirs.websiteTemplates, revision);
    record(
      'website-renderer',
      'bundle source on main',
      onMain ? 'pass' : 'fail',
      !present
        ? `${revision} is not in the Website Templates checkout`
        : onMain
          ? `${revision.slice(0, 8)} is on main`
          : `${revision.slice(0, 8)} exists but is not on Website Templates main`,
    );
  }
}

// SHCU: the institution's drafts must render with the renderer Becomuna
// serves, in every installed pack, and its rehearsal must target that release.
if (!dirs.shcu) skip('shcu', 'shcu');
else {
  const work = resolve(dirs.shcu, 'docs/development/work');
  const website = JSON.parse(
    readFileSync(resolve(work, 'shcu-editorial-draft.json'), 'utf8'),
  );
  const brand = JSON.parse(
    readFileSync(resolve(work, 'shcu-brand-draft.json'), 'utf8'),
  );
  const rehearsal = readFileSync(
    resolve(work, 'check-shcu-render.mjs'),
    'utf8',
  );
  const rehearsed = /expectedRevision = '([0-9a-f]{40})'/.exec(rehearsal)?.[1];
  record(
    'shcu',
    'render rehearsal targets the served renderer',
    rehearsed === renderer.bundleSourceRevision ? 'pass' : 'fail',
    `rehearsal ${rehearsed ?? 'unpinned'}; Becomuna serves ${renderer.bundleSourceRevision}`,
  );
  for (const [check, validate, value] of [
    ['website draft', renderer.validateSiteWebsite, website],
    ['brand draft', renderer.validateSiteBrand, brand],
  ]) {
    try {
      validate(value);
      record('shcu', check + ' contract', 'pass', 'valid');
    } catch (error) {
      record('shcu', check + ' contract', 'fail', error.message);
    }
  }
  const packs = renderer.listReleasePacks();
  const render = (spec) => {
    const failures = new Map();
    for (const pack of packs) {
      try {
        const output = renderer.renderSiteSnapshot({
          templateContract: renderer.buildInstalledSiteContract(pack),
          brandTokens: brand,
          content: { website: spec },
        });
        if (!output) failures.set(pack, 'no output');
      } catch (error) {
        failures.set(pack, error.message);
      }
    }
    return failures;
  };
  const failures = render(website);
  const prune = (nav, page) =>
    nav
      .filter((entry) => entry.id !== page)
      .map((entry) =>
        entry.children
          ? { ...entry, children: prune(entry.children, page) }
          : entry,
      );
  // Attribute failures to pages: a page blocks rendering when removing it
  // (leaving a valid website) changes the first failure the renderer reports.
  const blocking = [];
  if (failures.size) {
    let remaining = website;
    for (let progress = true; progress && render(remaining).size;) {
      progress = false;
      for (const page of remaining.pages) {
        const before = render(remaining);
        if (!before.size) break;
        const without = {
          ...remaining,
          pages: remaining.pages.filter((entry) => entry.id !== page.id),
          nav: prune(remaining.nav, page.id),
        };
        try {
          renderer.validateSiteWebsite(without);
        } catch {
          continue;
        }
        const after = render(without);
        if (
          after.size < before.size ||
          [...after.values()][0] !== [...before.values()][0]
        ) {
          blocking.push(`${page.id} (${[...before.values()][0]})`);
          remaining = without;
          progress = true;
        }
      }
    }
  }
  record(
    'shcu',
    `draft renders in all ${packs.length} served packs`,
    failures.size ? 'fail' : 'pass',
    failures.size
      ? `${failures.size} of ${packs.length} packs fail; blocking pages: ${blocking.join('; ')}`
      : `${website.pages.length} pages`,
  );
}

// Database: the primary ledger must be an exact prefix of the manifest.
{
  const manifest = JSON.parse(
    readFileSync(
      resolve(root, 'packages/database/schema/migrations/manifest.json'),
      'utf8',
    ),
  ).migrations;
  let rows;
  if (!databaseUrl) {
    record(
      'database',
      'ledger',
      'skipped',
      `manifest ends at ${manifest.at(-1).version}; pass --database-url to read a ledger`,
    );
  } else {
    try {
      rows = execFileSync(
        'psql',
        [
          databaseUrl,
          '-XAtq',
          '-v',
          'ON_ERROR_STOP=1',
          '-c',
          'BEGIN READ ONLY',
          '-c',
          "SELECT version || '|' || model_sha256 || '|' || schema_sha256 FROM public.becomuna_migration_history ORDER BY version",
          '-c',
          'ROLLBACK',
        ],
        { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
      )
        .split('\n')
        .filter((line) => line.includes('|'));
    } catch (error) {
      // An unreachable database or a missing ledger is a failed check, not a
      // crash that hides the other results.
      const reason = String(error.stderr || error.message)
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
        .join(' ');
      record('database', 'ledger is a manifest prefix', 'fail', reason);
    }
  }
  if (rows) {
    const mismatch = rows.findIndex((row, index) => {
      const expected = manifest[index];
      return (
        !expected ||
        row !==
          `${expected.version}|${expected.modelSha256}|${expected.schemaSha256}`
      );
    });
    const pending = manifest.slice(rows.length).map((entry) => entry.version);
    record(
      'database',
      'ledger is a manifest prefix',
      mismatch === -1 ? 'pass' : 'fail',
      mismatch === -1
        ? `${rows.length} applied; pending: ${pending.join(', ') || 'none'}`
        : `row ${mismatch + 1} differs: ${rows[mismatch]}`,
    );
  }
}

const width = Math.max(
  ...results.map((entry) => (entry.area + ' ' + entry.check).length),
);
for (const entry of results) {
  const mark = { pass: '✓', fail: '✗', skipped: '-' }[entry.status];
  console.log(
    `${mark} ${(entry.area + ' ' + entry.check).padEnd(width)}  ${entry.detail}`,
  );
}
const jsonPath = option('json');
if (jsonPath)
  writeFileSync(jsonPath, JSON.stringify({ results }, null, 2) + '\n');
const skipped = results.filter((entry) => entry.status === 'skipped').length;
if (skipped)
  console.log(
    `${skipped} check(s) skipped${strict ? ' (--strict: failing)' : '; pass --strict to fail on skips'}`,
  );
if (results.some((entry) => entry.status === 'fail') || (strict && skipped > 0))
  process.exitCode = 1;
