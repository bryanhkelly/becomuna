import assert from 'node:assert/strict';
import process from 'node:process';
import { validateTemplateRelease } from '../packages/website-renderer/release.mjs';

function usage() {
  process.stderr.write(
    `Usage: node scripts/website-template-install.mjs <release-directory> <manifest-sha256> <source-revision>

Validates the release directory locally, then prints JSON suitable for
POST /api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/website-template-releases
(require an authenticated manager session and organization header).

Example:
  node scripts/website-template-install.mjs ./candidate-portfolio \\
    $(sha256sum candidate-portfolio/manifest.json | awk '{print $1}') \\
    $(git rev-parse HEAD)
`,
  );
}

const [directory, manifestSha256, sourceRevision] = process.argv.slice(2);
if (!directory || !manifestSha256 || !sourceRevision) {
  usage();
  process.exit(1);
}

assert.match(manifestSha256, /^[a-f0-9]{64}$/);
assert.match(sourceRevision, /^[a-f0-9]{40}$/);

const plan = validateTemplateRelease(directory, {
  manifestSha256,
  sourceRevision,
});

function packDisplayName(pack, code) {
  if (typeof pack.name === 'string' && pack.name.trim()) {
    return pack.name.trim();
  }
  return code;
}

const payload = {
  manifestSha256: plan.manifestSha256,
  sourceRevision: plan.sourceRevision,
  packs: plan.packs.map((pack) => ({
    code: pack.id,
    displayName: packDisplayName(pack.contract.pack, pack.id),
    contract: pack.contract,
  })),
};

process.stdout.write(JSON.stringify(payload, null, 2) + '\n');
