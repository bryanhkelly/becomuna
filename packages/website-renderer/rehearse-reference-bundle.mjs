import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { verifyReferenceBundle } from './verify-reference-bundle.mjs';

const digest = (value) => createHash('sha256').update(value).digest('hex');

// Offline rehearsal only. The caller must supply a trusted, isolated,
// immutable extracted release and an independently recorded manifest hash.
// No tenant input, credentials, publication, or production activation.
export async function rehearseReferenceBundle({
  root,
  manifestPath,
  manifestSha256,
  upstreamEvidence,
  authored,
}) {
  root = resolve(root);
  const { manifest, rendererEntry } = verifyReferenceBundle(
    root,
    manifestPath,
    manifestSha256,
  );
  const inventory = new Set(manifest.inventory.map((item) => item.path));
  for (const path of [
    'reference/registry.mjs',
    'reference/validate-registry.mjs',
  ]) {
    assert.ok(inventory.has(path), 'Missing release module: ' + path);
  }
  // Never import executable release code before verifying the entire bundle.
  const { renderPage } = await import(pathToFileURL(rendererEntry).href);
  const { loadReferenceRegistry } = await import(
    pathToFileURL(join(root, 'reference/registry.mjs')).href
  );
  const { validateReferenceRegistry } = await import(
    pathToFileURL(join(root, 'reference/validate-registry.mjs')).href
  );
  const registry = loadReferenceRegistry(root);
  const validation = validateReferenceRegistry(registry);
  assert.equal(validation.status, 'passed', JSON.stringify(validation.errors));
  const packs = registry.listPacks().filter((pack) => !pack.acceptanceOnly);
  assert.ok(packs.length > 0);
  assert.equal(packs.length, manifest.registryCounts.productPacks);
  const site = registry.getWebsite('shcu-demo');
  const brand = registry.getBrand('community');
  assert.ok(site.pages.length > 0);
  const cases = [];
  for (const pack of packs) {
    for (const page of site.pages) {
      for (const viewport of [320, 1280]) {
        const result = renderPage({
          pack,
          brand,
          website: site,
          pageId: page.id,
          viewport,
          registry,
          linkMode: 'static',
        });
        assert.equal(typeof result.html, 'string');
        assert.ok(result.html.length > 0 && result.html.length <= 1500000);
        assert.equal(typeof result.compositionId, 'string');
        cases.push({
          packId: pack.id,
          pageId: page.id,
          viewport,
          compositionId: result.compositionId,
          htmlSha256: digest(result.html),
        });
      }
    }
  }
  const report = {
    status: 'passed',
    release: manifest.version,
    manifestSha256,
    inventoryDigest: manifest.inventoryDigest,
    rendererDigest: manifest.rendererDigest,
    productPackCount: packs.length,
    fixture: site.id,
    cases,
    productionApproved: false,
  };
  // Reconcile the exact upstream consumer acceptance report, not merely
  // a successful invocation or a subset of the supported portfolio.
  assert.deepEqual(report, upstreamEvidence);
  if (!authored) return report;

  // Only execute the authored draft after the pinned synthetic consumer
  // baseline agrees. This is an offline acceptance input, not tenant runtime.
  for (const path of [
    'reference/validate-website.mjs',
    'reference/validate-rendered-shell.mjs',
    'reference/links.mjs',
  ]) {
    assert.ok(inventory.has(path), 'Missing release module: ' + path);
  }
  const { requireWebsiteSpec } = await import(
    pathToFileURL(join(root, 'reference/validate-website.mjs')).href
  );
  const { validateRenderedShell } = await import(
    pathToFileURL(join(root, 'reference/validate-rendered-shell.mjs')).href
  );
  const { staticPageFile } = await import(
    pathToFileURL(join(root, 'reference/links.mjs')).href
  );
  const website = requireWebsiteSpec(authored.website);
  assert.ok(authored.brand && typeof authored.brand === 'object');
  const paths = website.pages.map((page) => staticPageFile(page.id));
  assert.equal(new Set(paths).size, paths.length);
  const authoredCases = [];
  const failures = [];
  for (const pack of packs) {
    for (const page of website.pages) {
      for (const viewport of [320, 1280]) {
        const label = [pack.id, page.id, viewport].join('/');
        try {
          const result = renderPage({
            pack,
            brand: authored.brand,
            website,
            pageId: page.id,
            viewport,
            registry,
            linkMode: 'static',
          });
          assert.equal(typeof result.html, 'string');
          assert.ok(result.html.length > 0 && result.html.length <= 1500000);
          assert.equal(typeof result.compositionId, 'string');
          assert.deepEqual(result.budget.errors, []);
          const shell = validateRenderedShell(result.html, { label });
          assert.equal(shell.status, 'passed', shell.errors.join('; '));
          authoredCases.push({
            packId: pack.id,
            pageId: page.id,
            viewport,
            compositionId: result.compositionId,
            htmlSha256: digest(result.html),
          });
        } catch (error) {
          failures.push({ label, reason: String(error).slice(0, 500) });
        }
      }
    }
  }
  return {
    ...report,
    authored: {
      status: failures.length ? 'failed' : 'passed',
      websiteSha256: digest(JSON.stringify(authored.website)),
      brandSha256: digest(JSON.stringify(authored.brand)),
      paths,
      cases: authoredCases,
      failures,
      productionApproved: false,
    },
  };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  const [
    ,
    ,
    root,
    manifestPath,
    manifestSha256,
    evidencePath,
    websitePath,
    brandPath,
  ] = process.argv;
  if (
    !root ||
    !manifestPath ||
    !manifestSha256 ||
    !evidencePath ||
    Boolean(websitePath) !== Boolean(brandPath) ||
    process.argv.length > 8
  ) {
    throw new Error(
      'Usage: node rehearse-reference-bundle.mjs ROOT MANIFEST_PATH SHA256 UPSTREAM_EVIDENCE [WEBSITE_JSON BRAND_JSON]',
    );
  }
  const upstreamEvidence = JSON.parse(readFileSync(evidencePath, 'utf8'));
  const readDraft = (path) => {
    const data = readFileSync(path);
    assert.ok(data.length <= 2 * 1024 * 1024, 'Draft exceeds size limit');
    return JSON.parse(data.toString('utf8'));
  };
  const report = await rehearseReferenceBundle({
    root,
    manifestPath,
    manifestSha256,
    upstreamEvidence,
    ...(websitePath && brandPath
      ? {
          authored: {
            website: readDraft(websitePath),
            brand: readDraft(brandPath),
          },
        }
      : {}),
  });
  process.stdout.write(
    JSON.stringify({
      status: report.authored?.status ?? report.status,
      release: report.release,
      manifestSha256: report.manifestSha256,
      cases: report.cases.length,
      installed: false,
      ...(report.authored ? { authored: report.authored } : {}),
    }) + '\n',
  );
  if (report.authored?.status === 'failed') process.exitCode = 1;
}
