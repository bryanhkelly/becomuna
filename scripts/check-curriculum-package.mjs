// Check a curriculum package folder and make the zip file a person uploads.
//
//   npx tsx scripts/check-curriculum-package.mjs <folder> [zip file]
//
// The folder holds plan.json, content-map.json and the content files. The plan
// is checked by the importer's own validator and the zip by the reader the
// upload screen uses. Every problem is listed. Nothing is uploaded.
import { Buffer, File } from 'node:buffer';
import console from 'node:console';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import process from 'node:process';
import { crc32, deflateRawSync } from 'node:zlib';
import { reviewCurriculumPlan } from '../apps/api/src/modules/programs/curriculum-plan.ts';
import { compileCurriculumScaffold } from '../apps/api/src/modules/programs/curriculum-scaffold.ts';
import { readCurriculumPackage } from '../apps/web/src/lib/curriculum-package.ts';

const folder = resolve(process.argv[2] ?? '.');
const output = process.argv[3];

/** An ordinary zip of these files. */
function zip(files) {
  const parts = [];
  const directory = [];
  let offset = 0;
  for (const { name, bytes } of files) {
    const encoded = Buffer.from(name);
    const packed = deflateRawSync(bytes);
    const shared = Buffer.alloc(26);
    shared.writeUInt16LE(20, 0);
    shared.writeUInt16LE(0x0800, 2); // UTF-8 names
    shared.writeUInt16LE(8, 4);
    shared.writeUInt16LE(0x21, 8); // 1980-01-01, so equal files make equal zips
    shared.writeUInt32LE(crc32(bytes), 10);
    shared.writeUInt32LE(packed.length, 14);
    shared.writeUInt32LE(bytes.length, 18);
    shared.writeUInt16LE(encoded.length, 22);
    const place = Buffer.alloc(14);
    place.writeUInt32LE(offset, 10);
    parts.push(Buffer.from('PK\x03\x04', 'latin1'), shared, encoded, packed);
    directory.push(
      Buffer.from('PK\x01\x02\x14\x00', 'latin1'),
      shared,
      place,
      encoded,
    );
    offset += 4 + shared.length + encoded.length + packed.length;
  }
  const listing = Buffer.concat(directory);
  const end = Buffer.alloc(22);
  end.write('PK\x05\x06', 'latin1');
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(listing.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, listing, end]);
}

const names = readdirSync(folder, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile() && !entry.name.startsWith('.'))
  .map((entry) => join(entry.parentPath, entry.name))
  .map((path) => relative(folder, path).split(sep).join('/'))
  .filter(
    (name) =>
      ['plan.json', 'content-map.json'].includes(name) ||
      name.startsWith('content/'),
  )
  .sort();
const bytes = zip(
  names.map((name) => ({ name, bytes: readFileSync(join(folder, name)) })),
);

const problems = [];
let source;
let review;
try {
  source = await readCurriculumPackage(new File([bytes], 'package.zip'));
  for (const file of source.files) await file.read();
  review = reviewCurriculumPlan(source.plan);
  problems.push(
    ...source.problems,
    ...review.problems.map(({ path, message }) => `${path}: ${message}.`),
  );
  if (!names.includes('content-map.json')) {
    problems.push('content-map.json is missing.');
  }
} catch (error) {
  problems.push(error.message);
}
if (problems.length) {
  console.error(problems.map((problem) => `- ${problem}`).join('\n'));
  process.exit(1);
}

const { plan } = review;
// The publisher only affects record ids, not the checks or the digest.
const { planDigest } = compileCurriculumScaffold(
  plan,
  '00000000-0000-4000-8000-000000000000',
);
console.log(`${plan.packageKey}: revision ${plan.revision} can be imported.`);
if (plan.revision > 1) {
  console.log(
    `Revision ${plan.revision - 1} must already be imported and published.`,
  );
}
console.log(`Plan digest: ${planDigest}`);
for (const warning of [
  ...source.warnings,
  ...review.warnings.map(({ message }) => `${message}.`),
]) {
  console.log(`Note: ${warning}`);
}
const required = new Set(
  plan.courses.flatMap((course) =>
    course.deliveryPlans.flatMap((delivery) => delivery.requiredAssetKeys),
  ),
);
const present = new Set(source.files.map((file) => file.assetKey));
for (const { key } of plan.assets) {
  if (present.has(key)) continue;
  console.log(
    `No file yet: ${key}${required.has(key) ? ' (required, so its course cannot be published)' : ' (optional)'}`,
  );
}
if (output) {
  writeFileSync(output, bytes);
  console.log(`Zip file: ${resolve(output)}`);
}
