import console from 'node:console';
import process from 'node:process';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  runFailures,
  verificationFailures,
} from './brentwood-verification.mjs';
const directory = process.argv[2];
if (!directory)
  throw new Error(
    'Usage: node scripts/promote-brentwood.mjs <verified artifact directory>',
  );
const vendor = 'apps/web/vendor';
const pin = JSON.parse(readFileSync(join(vendor, 'approved-baseline.json')));
const provenance = JSON.parse(readFileSync(join(directory, 'provenance.json')));
const bytes = readFileSync(join(directory, pin.filename));
for (const key of [
  'sourceRevision',
  'sha256',
  'integrity',
  'ciRunId',
  'filename',
]) {
  if (provenance[key] !== pin[key])
    throw new Error('Unapproved provenance: ' + key);
}
if (
  provenance.sourceClean !== true ||
  createHash('sha256').update(bytes).digest('hex') !== pin.sha256 ||
  'sha512-' + createHash('sha512').update(bytes).digest('base64') !==
    pin.integrity
) {
  throw new Error('Unapproved artifact');
}
const unverified = verificationFailures(pin);
if (!unverified.length && !pin.exception) {
  // Ask GitHub rather than trust the archive's own account of its run.
  const run = execFileSync(
    'gh',
    ['api', `repos/bryanhkelly/brentwood/actions/runs/${pin.ciRunId}`],
    { encoding: 'utf8' },
  );
  unverified.push(...runFailures(pin, JSON.parse(run)));
}
if (unverified.length) throw new Error(unverified.join('\n'));
const checksums = readFileSync(join(directory, 'SHA256SUMS'), 'utf8');
if (checksums.trim() !== pin.sha256 + '  ' + pin.filename)
  throw new Error('Checksum manifest mismatch');
const lock = JSON.parse(readFileSync('package-lock.json', 'utf8'));
const entry = lock.packages['node_modules/@becomuna/brentwood'];
if (entry.resolved !== 'file:apps/web/vendor/' + pin.filename)
  throw new Error('Run npm install to reconcile a different archive name');
entry.integrity = pin.integrity;
writeFileSync(join(vendor, pin.filename), bytes);
writeFileSync(
  join(vendor, 'provenance.json'),
  JSON.stringify(provenance, null, 2) + '\n',
);
writeFileSync(join(vendor, 'SHA256SUMS'), checksums);
writeFileSync('package-lock.json', JSON.stringify(lock, null, 2) + '\n');
if (pin.exception)
  console.log('Recorded exception: this archive is not CI verified.');
console.log(
  'Promoted exact approved Brentwood archive. Run npm ci and the full verification suite.',
);
