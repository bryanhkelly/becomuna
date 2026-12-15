import { renderEmbeddedSite, validate } from './renderer.mjs';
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

export const installedPackKind = 'becomuna-website-pack/v1';

/** Existing seven registry identities have no new-format marker. Never guess a mapping. */
export function isInstalledRendererContract(contract) {
  return contract?.kind === installedPackKind;
}

/** A template registry row must pin the exact approved artifact, not author-supplied style. */
export function validateInstalledContract(contract) {
  exactRecord(
    contract,
    ['kind', 'renderer', 'release', 'pack', 'packSha256'],
    'installed template contract',
  );
  exactRecord(
    contract.release,
    ['id', 'version', 'sourceRevision', 'manifestSha256', 'fileSha256'],
    'release provenance',
  );
  if (
    !isInstalledRendererContract(contract) ||
    canonicalJson(contract.renderer) !== canonicalJson(rendererIdentity()) ||
    !isIdentifier(contract.release.id) ||
    !isVersion(contract.release.version) ||
    !isSourceRevision(contract.release.sourceRevision) ||
    !isDigest(contract.release.manifestSha256) ||
    !isDigest(contract.release.fileSha256) ||
    contract.packSha256 !== sha256(canonicalJson(contract.pack))
  ) {
    throw new Error('Installed template identity mismatch');
  }
}

/**
 * Compose only the three immutable snapshot projections. A public definition
 * cannot replace its installed design pack, brand, or renderer version.
 * The caller has already authorized the snapshot and the media bindings.
 */
export function bindWebsiteSnapshot({
  templateContract,
  brandTokens,
  content,
}) {
  if (!isInstalledRendererContract(templateContract)) return null;
  validateInstalledContract(templateContract);
  exactRecord(content, ['website', 'content'], 'public website content');
  const definition = {
    version: rendererIdentity().version,
    pack: templateContract.pack,
    brand: brandTokens,
    website: content.website,
    content: content.content,
  };
  const canonical = canonicalJson(definition);
  if (canonical.length > 512000)
    throw new Error('Website definition exceeds bounds');
  const coverage = validate(definition);
  if (coverage.unusedContent.length) throw new Error('Unplaced content');
  return {
    definition,
    definitionDigest: sha256(
      canonicalJson({
        renderer: templateContract.renderer,
        release: templateContract.release,
        definition,
      }),
    ),
  };
}

export function renderWebsiteSnapshot(snapshot, options = {}) {
  const bound = bindWebsiteSnapshot(snapshot);
  if (!bound) return null;
  const html = renderEmbeddedSite(bound.definition, options);
  if (html.length > 1500000) throw new Error('Rendered website exceeds bounds');
  return {
    version: rendererIdentity().version,
    title: bound.definition.website.name,
    definitionDigest: bound.definitionDigest,
    html,
  };
}
