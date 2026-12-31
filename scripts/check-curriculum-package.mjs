// Check a curriculum package folder before anyone uploads it.
//
//   npx tsx scripts/check-curriculum-package.mjs <folder>
//
// The folder holds plan.json, content-map.json and the content files. The plan
// is checked by the importer's own validator and compiler. Nothing is uploaded.
import console from 'node:console';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, resolve, sep } from 'node:path';
import process from 'node:process';
import { compileCurriculumScaffold } from '../apps/api/src/modules/programs/curriculum-scaffold.ts';

const MiB = 1024 * 1024;
const document = ['.pdf', '.txt', '.html'];
// These two tables mirror migration 0185-curriculum-plan-content-kinds.
const extensions = {
  reading: document,
  guide: document,
  transcript: document,
  assessment: document,
  captions: ['.vtt', '.txt'],
  presentation: ['.pdf', '.pptx'],
  image: ['.png', '.jpg', '.jpeg', '.webp'],
  video: ['.mp4', '.webm'],
  audio: ['.mp3', '.m4a', '.webm'],
  activity: [...document, '.png', '.jpg', '.jpeg'],
  other: [...document, '.png', '.jpg', '.jpeg'],
};
const reading = ['reading', 'guide', 'transcript', 'captions', 'assessment'];
const task = [
  'presentation',
  'image',
  'guide',
  'assessment',
  'activity',
  'other',
  'reading',
];
const accepts = (activity) =>
  ({ reading, video: ['video', 'audio'] })[activity] ?? task;

const folder = resolve(process.argv[2] ?? '.');
const errors = [];
const pending = [];
const readJson = (name) => JSON.parse(readFileSync(join(folder, name), 'utf8'));

let plan;
let compiled;
let map;
try {
  plan = readJson('plan.json');
  map = readJson('content-map.json');
  // The publisher only affects record ids, not the checks or the digest.
  compiled = compileCurriculumScaffold(
    plan,
    '00000000-0000-4000-8000-000000000000',
  );
} catch (error) {
  console.error(`Not valid: ${error.message}`);
  process.exit(1);
}

if (plan.revision !== 1) errors.push('Only revision 1 can be imported.');
for (const { lessonKey } of compiled.blockers) {
  errors.push(`Lesson ${lessonKey} has no activities.`);
}
const kinds = new Map(plan.assets.map((asset) => [asset.key, asset.kind]));
const placed = new Set();
for (const lesson of plan.lessons) {
  for (const activity of lesson.activities ?? []) {
    for (const key of activity.assetKeys) {
      placed.add(key);
      if (!accepts(activity.kind).includes(kinds.get(key))) {
        errors.push(
          `${key} is a ${kinds.get(key)}; the ${activity.kind} activity ${lesson.key}/${activity.key} cannot hold it.`,
        );
      }
    }
  }
}
for (const key of kinds.keys()) {
  if (!placed.has(key)) errors.push(`${key} is not placed in any activity.`);
}
const required = new Set();
for (const course of compiled.candidates) {
  const inCourse = new Set(
    course.units.flatMap((unit) =>
      unit.lessons.flatMap((lesson) =>
        lesson.activities.flatMap((activity) => activity.plannedAssetKeys),
      ),
    ),
  );
  for (const delivery of course.deliveryPlans) {
    for (const key of delivery.requiredAssetKeys) {
      required.add(key);
      if (!inCourse.has(key)) {
        errors.push(
          `${course.externalKey} requires ${key} but no activity in that course holds it.`,
        );
      }
    }
  }
}

if (map.packageKey !== plan.packageKey) {
  errors.push('content-map.json names a different packageKey.');
}
const mapped = new Set();
const files = [];
for (const { assetKey, file, origin, rights } of map.content) {
  const kind = kinds.get(assetKey);
  if (!kind) {
    errors.push(`content-map.json names unknown asset ${assetKey}.`);
    continue;
  }
  if (mapped.has(assetKey)) errors.push(`${assetKey} is mapped twice.`);
  mapped.add(assetKey);
  if (!['original', 'third-party'].includes(origin) || !rights?.trim()) {
    errors.push(`${assetKey} needs an origin and a rights statement.`);
  }
  if (!file) {
    pending.push(assetKey);
    continue;
  }
  const path = resolve(folder, file);
  if (!path.startsWith(folder + sep)) {
    errors.push(`${assetKey} points outside the package.`);
  } else if (!extensions[kind].includes(extname(file).toLowerCase())) {
    errors.push(`${file} is not a file type a ${kind} can use.`);
  } else if (!existsSync(path)) {
    pending.push(assetKey);
  } else {
    const { size } = statSync(path);
    if (size < 1 || size > 100 * MiB) {
      errors.push(`${file} must have content and be at most 100 MiB.`);
    }
    files.push({ assetKey, file, size });
  }
}
for (const key of kinds.keys()) {
  if (!mapped.has(key)) errors.push(`${key} is missing from content-map.json.`);
}

if (errors.length) {
  console.error(errors.map((error) => `- ${error}`).join('\n'));
  process.exit(1);
}

const batches = [];
let room = 0;
for (const item of files) {
  const last = batches.at(-1);
  if (!last || last.length === 20 || item.size > room) {
    batches.push([item]);
    room = 200 * MiB - item.size;
  } else {
    last.push(item);
    room -= item.size;
  }
}
console.log(`${plan.packageKey}: the plan can be imported.`);
console.log(`Plan digest: ${compiled.planDigest}`);
batches.forEach((batch, index) => {
  console.log(`Upload batch ${index + 1}:`);
  for (const { assetKey, file } of batch) console.log(`  ${assetKey}: ${file}`);
});
for (const key of pending) {
  console.log(
    `No file yet: ${key}${required.has(key) ? ' (required, so its course cannot be published)' : ' (optional)'}`,
  );
}
