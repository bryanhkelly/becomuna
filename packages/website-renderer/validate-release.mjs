import process from 'node:process';
import { validateTemplateRelease } from './release.mjs';
const [directory, manifestSha256, sourceRevision] = process.argv.slice(2);
if (
  !directory ||
  !manifestSha256 ||
  !sourceRevision ||
  process.argv.length !== 5
) {
  throw new Error(
    'Usage: node validate-release.mjs DIRECTORY APPROVED_MANIFEST_SHA256 APPROVED_SOURCE_REVISION',
  );
}
process.stdout.write(
  JSON.stringify(
    validateTemplateRelease(directory, { manifestSha256, sourceRevision }),
    null,
    2,
  ) + '\n',
);
