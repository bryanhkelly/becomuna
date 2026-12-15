import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import process from 'node:process';

const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
const hash = /^[a-f0-9]{64}$/;
const safePath = /^[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)*$/;
const maxFiles = 10000;
const maxBytes = 128 * 1024 * 1024;

function regularFile(root, path) {
  if (
    typeof path !== 'string' ||
    !safePath.test(path) ||
    path.split('/').some((part) => part === '.' || part === '..')
  ) {
    throw new Error('Unsafe reference release path');
  }
  let current = root;
  for (const part of path.split('/')) {
    current = join(current, part);
    if (lstatSync(current).isSymbolicLink()) {
      throw new Error('Reference release symlink: ' + path);
    }
  }
  if (!lstatSync(current).isFile()) {
    throw new Error('Reference release is not a regular file: ' + path);
  }
  return current;
}

// The root must be an isolated, extracted candidate, not a source checkout.
// The expected digest must come from independently reviewed release evidence,
// never from the candidate manifest itself. This does not grant installation.
export function verifyReferenceBundle(root, manifestPath, approvedDigest) {
  root = resolve(root);
  if (!lstatSync(root).isDirectory() || lstatSync(root).isSymbolicLink()) {
    throw new Error('Reference release root must be an isolated directory');
  }
  if (typeof approvedDigest !== 'string' || !hash.test(approvedDigest)) {
    throw new Error('An independently supplied manifest digest is required');
  }
  const manifestFile = regularFile(root, manifestPath);
  if (lstatSync(manifestFile).size > 4 * 1024 * 1024) {
    throw new Error('Reference manifest exceeds size limit');
  }
  const raw = readFileSync(manifestFile);
  if (digest(raw) !== approvedDigest) {
    throw new Error('Reference manifest digest mismatch');
  }
  const manifest = JSON.parse(raw.toString('utf8'));
  if (
    manifest.format !== 'website-templates-reference-release/v2' ||
    !/^reference-\d+\.\d+\.\d+$/.test(manifest.version) ||
    manifest.version !== 'reference-' + manifest.rendererVersion ||
    !Array.isArray(manifest.inventory) ||
    !manifest.inventory.length ||
    manifest.inventory.length > maxFiles
  ) {
    throw new Error('Unsupported reference release manifest');
  }
  const expected = new Set([manifestPath]);
  let total = 0;
  let previous = '';
  for (const item of manifest.inventory) {
    if (
      !item ||
      typeof item.path !== 'string' ||
      item.path <= previous ||
      expected.has(item.path) ||
      typeof item.sha256 !== 'string' ||
      !hash.test(item.sha256) ||
      !Number.isSafeInteger(item.bytes) ||
      item.bytes < 0
    ) {
      throw new Error('Invalid or unordered reference inventory');
    }
    previous = item.path;
    expected.add(item.path);
    total += item.bytes;
    if (total > maxBytes)
      throw new Error('Reference bundle exceeds size limit');
    const file = regularFile(root, item.path);
    if (
      lstatSync(file).size !== item.bytes ||
      digest(readFileSync(file)) !== item.sha256
    ) {
      throw new Error('Reference file digest mismatch: ' + item.path);
    }
  }
  if (
    digest(JSON.stringify(manifest.inventory)) !== manifest.inventoryDigest ||
    digest(
      JSON.stringify(
        manifest.inventory.filter((item) => item.path.startsWith('reference/')),
      ),
    ) !== manifest.rendererDigest
  ) {
    throw new Error('Reference inventory digest mismatch');
  }
  const found = new Set();
  const directories = new Set();
  for (const path of expected) {
    const parts = path.split('/');
    for (let i = 1; i < parts.length; i += 1) {
      directories.add(parts.slice(0, i).join('/'));
    }
  }
  function walk(directory, prefix = '') {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const path = prefix + entry.name;
      if (entry.isDirectory()) {
        if (!directories.has(path))
          throw new Error('Unexpected reference directory: ' + path);
        walk(join(directory, entry.name), path + '/');
      } else {
        regularFile(root, path);
        if (!expected.has(path))
          throw new Error('Unexpected reference file: ' + path);
        found.add(path);
      }
    }
  }
  walk(root);
  if (found.size !== expected.size)
    throw new Error('Reference inventory incomplete');
  const contractPath = 'contracts/reference-contract.json';
  if (!expected.has(contractPath) || !expected.has('registry/manifest.json')) {
    throw new Error('Reference contract or registry missing');
  }
  const contract = JSON.parse(
    readFileSync(regularFile(root, contractPath), 'utf8'),
  );
  const registry = JSON.parse(
    readFileSync(regularFile(root, 'registry/manifest.json'), 'utf8'),
  );
  if (
    contract.version !== manifest.contractVersion ||
    contract.renderer?.version !== manifest.rendererVersion ||
    registry.rendererVersion !== manifest.rendererVersion ||
    registry.contractVersion !== manifest.contractVersion ||
    !expected.has(contract.renderer?.module) ||
    !/^reference\/[A-Za-z0-9._-]+\.mjs$/.test(contract.renderer.module)
  ) {
    throw new Error('Reference renderer contract mismatch');
  }
  return {
    manifest,
    manifestSha256: approvedDigest,
    rendererEntry: regularFile(root, contract.renderer.module),
  };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  const [, , root, manifestPath, approvedDigest] = process.argv;
  if (!root || !manifestPath || !approvedDigest) {
    throw new Error(
      'Usage: node verify-reference-bundle.mjs ROOT MANIFEST_PATH APPROVED_SHA256',
    );
  }
  const result = verifyReferenceBundle(root, manifestPath, approvedDigest);
  process.stdout.write(
    JSON.stringify({
      version: result.manifest.version,
      manifestSha256: result.manifestSha256,
      rendererDigest: result.manifest.rendererDigest,
      inventoryDigest: result.manifest.inventoryDigest,
      installed: false,
    }) + '\n',
  );
}
