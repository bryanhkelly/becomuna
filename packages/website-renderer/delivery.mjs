import {
  isInstalledRendererContract as isCandidateContract,
  renderWebsiteSnapshot as renderCandidateSnapshot,
} from './snapshot.mjs';
import {
  isInstalledSiteContract,
  renderSiteSnapshot,
} from './site-renderer.mjs';

/**
 * Single public rendering entry for preview and published readback.
 * Dispatches on the installed contract kind only; there is no fallback
 * between versions. Candidate 0.1.0 (becomuna-website-pack/v1) snapshots
 * keep their exact pinned bytes; becomuna-website-pack/v2 is the canonical
 * composition renderer. Anything else is not a versioned renderer contract.
 */
export function isInstalledRendererContract(contract) {
  return isCandidateContract(contract) || isInstalledSiteContract(contract);
}

export function renderWebsiteSnapshot(snapshot, options = {}) {
  if (isInstalledSiteContract(snapshot?.templateContract)) {
    return renderSiteSnapshot(snapshot, { offerings: options.offerings });
  }
  return renderCandidateSnapshot(snapshot, options);
}
