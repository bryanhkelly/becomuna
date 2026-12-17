#!/usr/bin/env node
// Dry-run install payload for the governed template registry job.
// Writes nothing to any database; registration goes through the canonical
// ws06_register_installed_template_pack function (0107) under the platform
// permission install_website_templates.
//
//   node scripts/website-template-install.mjs --bundle
//     The pinned composition release (becomuna-website-pack/v2), every
//     product pack, exactly as POST .../website-template-releases accepts it.
//
// This is the only installable release. Candidate becomuna-template-release/v1
// directories remain readable by packages/website-renderer/validate-release.mjs
// for review, but 0107 refuses to register them.
import process from 'node:process';
import {
  siteReleaseInstallPayload,
  validateSiteReleasePayload,
} from '../packages/website-renderer/site-release.mjs';

const args = process.argv.slice(2);
if (args.length !== 1 || args[0] !== '--bundle') {
  process.stderr.write('usage: website-template-install.mjs --bundle\n');
  process.exit(1);
}
const payload = siteReleaseInstallPayload();
validateSiteReleasePayload(
  {
    manifestSha256: payload.manifestSha256,
    sourceRevision: payload.sourceRevision,
  },
  payload.packs,
);
process.stdout.write(JSON.stringify(payload, null, 2) + '\n');
