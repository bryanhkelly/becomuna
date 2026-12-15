#!/usr/bin/env node
import { resolve } from 'node:path';
import { validateTemplateRelease } from '../packages/website-renderer/release.mjs';

const [directoryArg, manifestSha256, sourceRevision] = process.argv.slice(2);
if (!directoryArg || !manifestSha256 || !sourceRevision) {
  console.error(
    'usage: website-template-install.mjs <release-directory> <manifest-sha256> <source-revision>',
  );
  process.exit(1);
}
const directory = resolve(directoryArg);
const plan = validateTemplateRelease(directory, {
  manifestSha256,
  sourceRevision,
});
const payload = {
  manifestSha256: plan.manifestSha256,
  sourceRevision: plan.sourceRevision,
  packs: plan.packs.map((pack) => {
    const packRecord = pack.contract.pack;
    const displayName =
      packRecord &&
      typeof packRecord === 'object' &&
      typeof packRecord.name === 'string' &&
      packRecord.name.trim()
        ? packRecord.name.trim()
        : pack.id;
    return {
      code: pack.id,
      displayName,
      contract: pack.contract,
    };
  }),
};
process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);