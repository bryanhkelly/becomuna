import { listZip, type ZipEntry } from './zip-reader.js';

/** The API's limits for a plan and for one content batch. */
export const planMaximumBytes = 8_000_000;
export const contentBatchMaximumFiles = 20;
export const contentBatchMaximumBytes = 200 * 1024 * 1024;
export const contentFileMaximumBytes = 100 * 1024 * 1024;

const documents = ['application/pdf', 'text/plain', 'text/html'];
const handouts = [...documents, 'image/png', 'image/jpeg'];
export const contentTypes: Readonly<Record<string, readonly string[]>> = {
  reading: documents,
  guide: documents,
  transcript: documents,
  assessment: documents,
  captions: ['text/vtt', 'text/plain'],
  presentation: [
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  ],
  image: ['image/png', 'image/jpeg', 'image/webp'],
  video: ['video/mp4', 'video/webm'],
  audio: ['audio/mpeg', 'audio/mp4', 'audio/webm'],
  activity: handouts,
  other: handouts,
};

/** A zip names no file types, so they follow the name. */
const extensionTypes: Readonly<Record<string, readonly string[]>> = {
  pdf: ['application/pdf'],
  txt: ['text/plain'],
  html: ['text/html'],
  htm: ['text/html'],
  vtt: ['text/vtt'],
  pptx: [
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  ],
  png: ['image/png'],
  jpg: ['image/jpeg'],
  jpeg: ['image/jpeg'],
  webp: ['image/webp'],
  mp4: ['video/mp4', 'audio/mp4'],
  m4a: ['audio/mp4'],
  mp3: ['audio/mpeg'],
  webm: ['video/webm', 'audio/webm'],
};

export interface PackageFile {
  assetKey: string;
  title: string;
  name: string;
  size: number;
  /** What the package says about the right to use this file. */
  rights: string;
  read: () => Promise<File>;
}

/** A plan with the files that came with it, if any. */
export interface CurriculumPackage {
  plan: Record<string, unknown>;
  planFile: File;
  files: readonly PackageFile[];
  /** What is wrong with the files; the API checks the plan itself. */
  problems: readonly string[];
  warnings: readonly string[];
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown) => (typeof value === 'string' ? value : '');
const records = (value: unknown) =>
  Array.isArray(value) ? value.filter(isRecord) : [];

function parse(source: string, name: string) {
  let value: unknown;
  try {
    value = JSON.parse(source);
  } catch (error) {
    throw new Error(
      `${name} is not valid JSON: ${error instanceof Error ? error.message : 'it cannot be read'}`,
      { cause: error },
    );
  }
  if (!isRecord(value)) throw new Error(`${name} must hold one JSON object.`);
  return value;
}

/** The entries of a package, without system files or one folder around it all. */
function packageEntries(entries: readonly ZipEntry[]) {
  const own = entries.filter(
    ({ name }) =>
      !name.startsWith('__MACOSX/') &&
      !/(?:^|\/)(?:\.DS_Store|Thumbs\.db)$/.test(name),
  );
  const folder = own[0]?.name.split('/')[0] ?? '';
  const wrapped = own.every(({ name }) => name.startsWith(`${folder}/`));
  return new Map(
    own.map((entry) => [
      wrapped ? entry.name.slice(folder.length + 1) : entry.name,
      entry,
    ]),
  );
}

async function readJson(entry: ZipEntry, name: string) {
  if (entry.size > planMaximumBytes) {
    throw new Error(`${name} must be at most 8 MB.`);
  }
  return (await entry.read()).text();
}

function matchFiles(
  plan: Record<string, unknown>,
  map: Record<string, unknown>,
  entries: ReadonlyMap<string, ZipEntry>,
) {
  const problems: string[] = [];
  const files: PackageFile[] = [];
  const assets = new Map(
    records(plan['assets']).map((asset) => [text(asset['key']), asset]),
  );
  const seen = new Set<string>();
  const used = new Set<string>();
  if (map['packageKey'] !== plan['packageKey']) {
    problems.push('content-map.json names a different packageKey.');
  }
  if (!Array.isArray(map['content'])) {
    problems.push('content-map.json has no content list.');
  }
  for (const item of records(map['content'])) {
    const assetKey = text(item['assetKey']);
    const asset = assets.get(assetKey);
    if (!asset) {
      problems.push(
        `content-map.json names ${assetKey || 'an item without a key'}, which the plan does not have.`,
      );
      continue;
    }
    if (seen.has(assetKey)) {
      problems.push(`content-map.json lists ${assetKey} twice.`);
      continue;
    }
    seen.add(assetKey);
    // A planned file that does not exist yet.
    if (item['file'] === null || item['file'] === undefined) continue;
    const name = text(item['file']).replace(/^\.\//, '');
    const entry = entries.get(name);
    if (!entry) {
      problems.push(
        `${name || assetKey} is named for ${assetKey}, but it is not in the zip.`,
      );
      continue;
    }
    used.add(name);
    const kind = text(asset['kind']);
    const extension = /\.([^./]+)$/.exec(name)?.[1]?.toLowerCase() ?? '';
    const type = extensionTypes[extension]?.find((candidate) =>
      contentTypes[kind]?.includes(candidate),
    );
    const rights = text(item['rights']).trim();
    if (!type) {
      problems.push(
        `${name} is not a file type that ${assetKey} (${kind}) can use.`,
      );
    }
    if (entry.size < 1 || entry.size > contentFileMaximumBytes) {
      problems.push(`${name} must have content and be at most 100 MB.`);
    }
    if (!rights) problems.push(`${assetKey} needs a rights statement.`);
    files.push({
      assetKey,
      title: text(asset['title']) || assetKey,
      name,
      size: entry.size,
      rights,
      read: async () =>
        new File([await entry.read()], name.split('/').at(-1) ?? name, {
          type: type ?? '',
        }),
    });
  }
  const unused = [...entries.keys()].filter(
    (name) =>
      name !== 'plan.json' && name !== 'content-map.json' && !used.has(name),
  );
  const missing = [...assets.keys()].filter((key) => key && !seen.has(key));
  return {
    files,
    problems,
    warnings: [
      ...missing.map((key) => `content-map.json does not list ${key}.`),
      ...unused.map((name) => `${name} is not used by the plan.`),
    ],
  };
}

/** Read a plan on its own (.json) or with its files (.zip). */
export async function readCurriculumPackage(
  source: File,
): Promise<CurriculumPackage> {
  const planOf = (value: string) => {
    const plan = parse(value, 'The plan');
    const file = new File([value], 'plan.json', { type: 'application/json' });
    return { plan, planFile: file };
  };
  if (!source.name.toLowerCase().endsWith('.zip')) {
    if (source.size > planMaximumBytes) {
      throw new Error('A plan must be at most 8 MB.');
    }
    return {
      ...planOf(await source.text()),
      files: [],
      problems: [],
      warnings: [],
    };
  }
  const entries = packageEntries(await listZip(source));
  const planEntry = entries.get('plan.json');
  if (!planEntry) throw new Error('The zip file has no plan.json.');
  const read = planOf(await readJson(planEntry, 'plan.json'));
  const mapEntry = entries.get('content-map.json');
  if (!mapEntry) {
    return {
      ...read,
      files: [],
      problems:
        entries.size > 1
          ? [
              'The zip file has no content-map.json, so its files cannot be matched to the plan.',
            ]
          : [],
      warnings: [],
    };
  }
  const map = parse(
    await readJson(mapEntry, 'content-map.json'),
    'content-map.json',
  );
  return { ...read, ...matchFiles(read.plan, map, entries) };
}

/** Split files, in order, into batches within the API's limits. */
export function contentBatches<T extends { size: number }>(
  files: readonly T[],
): T[][] {
  const batches: T[][] = [];
  let room = 0;
  for (const file of files) {
    const last = batches.at(-1);
    if (!last || last.length === contentBatchMaximumFiles || file.size > room) {
      batches.push([file]);
      room = contentBatchMaximumBytes - file.size;
    } else {
      last.push(file);
      room -= file.size;
    }
  }
  return batches;
}
