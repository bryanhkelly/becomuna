import { canonicalJson, exactRecord } from './identity.mjs';
import {
  buildInstalledSiteContract,
  bundleManifestSha256,
  bundleSourceRevision,
  listReleasePacks,
} from './site-renderer.mjs';

/**
 * Install payload for the pinned composition release: every product pack
 * as the exact registry contract the governed install registers. Dry run
 * only; nothing is written to any database.
 */
export function siteReleaseInstallPayload() {
  return {
    manifestSha256: bundleManifestSha256,
    sourceRevision: bundleSourceRevision,
    packs: listReleasePacks().map((code) => {
      const contract = buildInstalledSiteContract(code);
      return { code, displayName: contract.pack.displayName, contract };
    }),
  };
}

/**
 * A v2 install payload can only name packs that ship in the deployed,
 * digest-verified bundle, byte-for-byte. Subsets are allowed (curation);
 * any other contract, release or renderer identity is rejected.
 */
export function validateSiteReleasePayload(approval, packs) {
  exactRecord(
    approval,
    ['manifestSha256', 'sourceRevision'],
    'release approval',
  );
  if (
    approval.manifestSha256 !== bundleManifestSha256 ||
    approval.sourceRevision !== bundleSourceRevision ||
    !Array.isArray(packs) ||
    packs.length < 1 ||
    packs.length > 64
  ) {
    throw new Error('Unapproved composition release');
  }
  const seen = new Set();
  for (const item of packs) {
    exactRecord(item, ['code', 'displayName', 'contract'], 'release pack');
    if (seen.has(item.code)) throw new Error('Duplicate pack');
    seen.add(item.code);
    if (
      typeof item.displayName !== 'string' ||
      !item.displayName.trim() ||
      item.displayName.length > 200 ||
      canonicalJson(item.contract) !==
        canonicalJson(buildInstalledSiteContract(item.code))
    ) {
      throw new Error('Pack is not part of the pinned release');
    }
  }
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
