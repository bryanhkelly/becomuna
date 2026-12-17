#!/usr/bin/env node
// Dry-run install payload for the governed template registry job.
// Writes nothing to any database; registration goes through the canonical
// ws06_register_installed_template_pack function under its own authorization.
//
//   node scripts/website-template-install.mjs --bundle
//     Pinned composition release (becomuna-website-pack/v2), all product packs.
//   node scripts/website-template-install.mjs DIRECTORY MANIFEST_SHA256 SOURCE_REVISION
//     Operator-approved becomuna-template-release/v1 directory (candidate 0.1.0).
import process from 'node:process';
import { resolve } from 'node:path';
import { validateTemplateRelease } from '../packages/website-renderer/release.mjs';
import {
  siteReleaseInstallPayload,
  validateSiteReleasePayload,
} from '../packages/website-renderer/site-release.mjs';

const args = process.argv.slice(2);
let payload;
if (args.length === 1 && args[0] === '--bundle') {
  payload = siteReleaseInstallPayload();
  validateSiteReleasePayload(
    {
      manifestSha256: payload.manifestSha256,
      sourceRevision: payload.sourceRevision,
    },
    payload.packs,
  );
} else if (args.length === 3) {
  const [directory, manifestSha256, sourceRevision] = args;
  const plan = validateTemplateRelease(resolve(directory), {
    manifestSha256,
    sourceRevision,
  });
  payload = {
    manifestSha256: plan.manifestSha256,
    sourceRevision: plan.sourceRevision,
    packs: plan.packs.map((pack) => ({
      code: pack.id,
      displayName: pack.id,
      contract: pack.contract,
    })),
  };
} else {
  process.stderr.write(
    'usage: website-template-install.mjs --bundle | DIRECTORY MANIFEST_SHA256 SOURCE_REVISION\n',
  );
  process.exit(1);
}
process.stdout.write(JSON.stringify(payload, null, 2) + '\n');
