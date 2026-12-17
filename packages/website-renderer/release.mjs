import {
  constants,
  lstatSync,
  openSync,
  fstatSync,
  readFileSync,
  closeSync,
  readdirSync,
} from 'node:fs';
import { join } from 'node:path';
import { URL } from 'node:url';
import { renderPage, validate } from './renderer.mjs';
import {
  canonicalJson,
  exactRecord,
  isDigest,
  isIdentifier,
  isSourceRevision,
  isVersion,
  rendererIdentity,
  sha256,
} from './identity.mjs';
import {
  installedPackKind,
  bindWebsiteSnapshot,
  validateInstalledContract,
} from './snapshot.mjs';

const { fixtures } = JSON.parse(
  readFileSync(new URL('./fixtures.json', import.meta.url), 'utf8'),
);
const fileLimit = 128000;
function readRegular(directory, name) {
  const fd = openSync(
    join(directory, name),
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.size < 1 || stat.size > fileLimit)
      throw new Error('Invalid release file');
    const bytes = readFileSync(fd);
    if (bytes.length !== stat.size || bytes.length > fileLimit)
      throw new Error('Release file changed');
    return bytes;
  } finally {
    closeSync(fd);
  }
}

function parse(bytes) {
  const raw = bytes.toString('utf8');
  if (sha256(raw) !== sha256(bytes)) throw new Error('Invalid release UTF-8');
  return JSON.parse(raw);
}

/**
 * Read-only dry run: no registry insert, publication or asset write. The
 * approved manifest digest and source commit come from the trusted operator,
 * not from the package. Flat directories only; no archives or executable files.
 */
export function validateTemplateRelease(directory, approval) {
  exactRecord(
    approval,
    ['manifestSha256', 'sourceRevision'],
    'release approval',
  );
  if (
    !isDigest(approval.manifestSha256) ||
    !isSourceRevision(approval.sourceRevision) ||
    !lstatSync(directory).isDirectory()
  )
    throw new Error('Invalid approved release');
  const filenames = readdirSync(directory).sort();
  if (filenames.length < 2 || filenames.length > 20)
    throw new Error('Release file count outside bounds');
  const manifestBytes = readRegular(directory, 'manifest.json');
  if (sha256(manifestBytes) !== approval.manifestSha256)
    throw new Error('Unapproved manifest digest');
  const manifest = parse(manifestBytes);
  exactRecord(
    manifest,
    ['format', 'releaseId', 'version', 'sourceRevision', 'renderer', 'packs'],
    'release manifest',
  );
  if (
    manifest.format !== 'becomuna-template-release/v1' ||
    !isIdentifier(manifest.releaseId) ||
    !isVersion(manifest.version) ||
    manifest.sourceRevision !== approval.sourceRevision ||
    canonicalJson(manifest.renderer) !== canonicalJson(rendererIdentity()) ||
    !Array.isArray(manifest.packs) ||
    manifest.packs.length < 1 ||
    manifest.packs.length > 19
  ) {
    throw new Error('Unsupported release or renderer');
  }
  const seen = new Set();
  const expected = ['manifest.json'];
  const plan = [];
  for (const entry of manifest.packs) {
    exactRecord(
      entry,
      ['id', 'version', 'file', 'sha256'],
      'pack manifest entry',
    );
    if (
      !isIdentifier(entry.id) ||
      !isVersion(entry.version) ||
      entry.file !== entry.id + '.json' ||
      !isDigest(entry.sha256) ||
      seen.has(entry.id)
    ) {
      throw new Error('Invalid pack identity or path');
    }
    seen.add(entry.id);
    expected.push(entry.file);
    const bytes = readRegular(directory, entry.file);
    if (sha256(bytes) !== entry.sha256)
      throw new Error('Pack checksum mismatch');
    const pack = parse(bytes);
    if (pack.id !== entry.id || pack.version !== entry.version)
      throw new Error('Pack identity mismatch');
    const contract = {
      kind: installedPackKind,
      renderer: manifest.renderer,
      release: {
        id: manifest.releaseId,
        version: manifest.version,
        sourceRevision: manifest.sourceRevision,
        manifestSha256: approval.manifestSha256,
        fileSha256: entry.sha256,
      },
      pack,
      packSha256: sha256(canonicalJson(pack)),
    };
    // Real smoke rendering across both supported institutional fixture shapes.
    for (const fixture of fixtures) {
      const snapshot = bindWebsiteSnapshot({
        templateContract: contract,
        brandTokens: fixture.brand,
        content: { website: fixture.website, content: fixture.content },
      });
      validate(snapshot.definition);
      for (const page of snapshot.definition.website.pages) {
        renderPage(snapshot.definition, page.id);
      }
    }
    plan.push({ id: entry.id, version: entry.version, contract });
  }
  if (canonicalJson(filenames) !== canonicalJson(expected.sort()))
    throw new Error('Unexpected release files');
  return {
    manifestSha256: approval.manifestSha256,
    sourceRevision: approval.sourceRevision,
    packs: plan,
    installed: false,
  };
}

/**
 * Verify an install payload (code, displayName, contract per pack) against
 * an operator approval. Proves the payload is the complete membership of
 * one approved release, not isolated pack digests. The approval digest is
 * sha256 of the canonical JSON manifest reconstructed from the payload, so a
 * release directory must store its manifest in canonical form for the
 * directory and payload approvals to coincide. Ported from PR #174.
 */
export function validateTemplateReleasePayload(approval, packs) {
  exactRecord(
    approval,
    ['manifestSha256', 'sourceRevision'],
    'release approval',
  );
  if (
    !isDigest(approval.manifestSha256) ||
    !isSourceRevision(approval.sourceRevision) ||
    !Array.isArray(packs) ||
    packs.length < 1 ||
    packs.length > 19
  ) {
    throw new Error('Invalid approved release');
  }
  const manifestPacks = [];
  const seen = new Set();
  let releaseId;
  let releaseVersion;
  let renderer;
  for (const item of packs) {
    exactRecord(item, ['code', 'displayName', 'contract'], 'release pack');
    if (
      typeof item.displayName !== 'string' ||
      !item.displayName.trim() ||
      item.displayName.length > 200
    ) {
      throw new Error('Invalid pack display name');
    }
    const contract = item.contract;
    validateInstalledContract(contract);
    const pack = contract.pack;
    if (item.code !== pack.id) throw new Error('Pack code mismatch');
    if (seen.has(item.code)) throw new Error('Duplicate pack');
    seen.add(item.code);
    if (releaseId === undefined) {
      releaseId = contract.release.id;
      releaseVersion = contract.release.version;
      renderer = contract.renderer;
    }
    if (
      contract.release.id !== releaseId ||
      contract.release.version !== releaseVersion ||
      canonicalJson(contract.renderer) !== canonicalJson(renderer) ||
      contract.release.sourceRevision !== approval.sourceRevision ||
      contract.release.manifestSha256 !== approval.manifestSha256
    ) {
      throw new Error('Mixed release membership');
    }
    manifestPacks.push({
      id: pack.id,
      version: pack.version,
      file: pack.id + '.json',
      sha256: contract.release.fileSha256,
    });
  }
  manifestPacks.sort((left, right) => (left.id < right.id ? -1 : 1));
  const manifest = {
    format: 'becomuna-template-release/v1',
    releaseId,
    version: releaseVersion,
    sourceRevision: approval.sourceRevision,
    renderer,
    packs: manifestPacks,
  };
  if (sha256(canonicalJson(manifest)) !== approval.manifestSha256)
    throw new Error('Unapproved manifest digest');
  return {
    manifestSha256: approval.manifestSha256,
    sourceRevision: approval.sourceRevision,
    packs: packs.map((item) => ({
      id: item.code,
      version: item.contract.pack.version,
      contract: item.contract,
    })),
    installed: false,
  };
}
