import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, afterEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { installTestDom } from './dom.js';
import { PackageCheckResult } from '../src/components/curriculum-package-check.js';
import { SessionPlans } from '../src/components/lesson-session-plans.js';
import type { createApi } from '../src/lib/api.js';
import {
  contentBatches,
  readCurriculumPackage,
} from '../src/lib/curriculum-package.js';
import {
  importCurriculumPackage,
  type CurriculumPlanCheck,
} from '../src/lib/curriculum-plan-import.js';
import { curriculumSchoolNeeded } from '../src/lib/curriculum-school.js';
import { listZip } from '../src/lib/zip-reader.js';

const dom = installTestDom();
const { cleanup, render } = await import('@testing-library/react');
afterEach(cleanup);

// The real example package, zipped by the tool that authors use.
const root = fileURLToPath(new URL('../../../', import.meta.url));
const folder = mkdtempSync(join(tmpdir(), 'curriculum-package-'));
const zipPath = join(folder, 'example.zip');
execFileSync(
  process.execPath,
  [
    '--import',
    'tsx',
    'scripts/check-curriculum-package.mjs',
    'scripts/shcu/curriculum/example-air-quality',
    zipPath,
  ],
  { cwd: root },
);
const bytes = readFileSync(zipPath);
after(() => {
  rmSync(folder, { recursive: true });
  dom.window.close();
});
const zip = (content: Uint8Array<ArrayBuffer> = bytes) =>
  new File([content], 'example.zip');
/** The package with one piece of text replaced by another of equal length. */
const patched = (from: string, to: string) => {
  const copy = Buffer.from(bytes);
  let at = copy.indexOf(from);
  assert.ok(at >= 0);
  for (; at >= 0; at = copy.indexOf(from, at + 1)) copy.write(to, at);
  return zip(copy);
};

void test('a zip brings its plan and each file, matched by the content map', async () => {
  const source = await readCurriculumPackage(zip());
  assert.deepEqual([source.problems, source.warnings], [[], []]);
  assert.equal(source.plan['packageKey'], 'example-air-quality');
  assert.deepEqual(
    source.files.map((file) => file.assetKey),
    ['m1-l1-reading', 'm1-l1-worksheet', 'm1-l2-plan-template'],
  );
  for (const item of source.files) {
    const file = await item.read();
    assert.equal(file.type, 'text/html');
    assert.ok(item.rights);
    assert.equal(
      await file.text(),
      readFileSync(
        join(root, 'scripts/shcu/curriculum/example-air-quality', item.name),
        'utf8',
      ),
    );
  }
});

void test('a plan on its own is read as JSON, and says where it is broken', async () => {
  const text = readFileSync(
    join(root, 'scripts/shcu/curriculum/example-air-quality/plan.json'),
    'utf8',
  );
  const source = await readCurriculumPackage(new File([text], 'plan.json'));
  assert.equal(source.files.length, 0);
  assert.equal(await source.planFile.text(), text);
  await assert.rejects(
    readCurriculumPackage(new File([text.slice(0, -3)], 'plan.json')),
    /The plan is not valid JSON/,
  );
});

void test('a missing or damaged file is found', async () => {
  const missing = await readCurriculumPackage(
    patched('content/m1-l1-reading.html', 'content/m1-l1-renamed.html'),
  );
  assert.deepEqual(missing.problems, [
    'content/m1-l1-reading.html is named for m1-l1-reading, but it is not in the zip.',
  ]);
  assert.deepEqual(missing.warnings, [
    'content/m1-l1-renamed.html is not used by the plan.',
  ]);
  await assert.rejects(
    readCurriculumPackage(zip(new Uint8Array(100))),
    /not a zip file/,
  );
  const damaged = Buffer.from(bytes);
  const [first] = await listZip(zip());
  const start = 30 + Buffer.byteLength(first!.name);
  damaged.fill(0, start + 20, start + 60);
  const [broken] = await listZip(zip(damaged));
  await assert.rejects(broken!.read(), /damaged/);
});

void test('files are split into batches the API accepts', () => {
  const MiB = 1024 * 1024;
  const sizes = (list: number[]) =>
    contentBatches(list.map((size) => ({ size }))).map((batch) => batch.length);
  assert.deepEqual(sizes(Array<number>(45).fill(1)), [20, 20, 5]);
  assert.deepEqual(sizes([100 * MiB, 100 * MiB, 1, 1]), [2, 2]);
  assert.deepEqual(sizes([]), []);
});

void test('importing a package uploads the plan, then its files; a retry repeats the same commands', async () => {
  const source = await readCurriculumPackage(zip());
  const importId = '12345678-1234-4234-8234-123456789abc';
  const sent: { path: string; body: Record<string, unknown> }[] = [];
  const reply = (data: unknown) => Promise.resolve({ data });
  const client = {
    GET: () =>
      reply({
        importId,
        packageKey: 'example-air-quality',
        revision: 1,
        planDigest: 'a'.repeat(64),
        content: source.files.map((file, index) => ({
          assetKey: file.assetKey,
          title: file.title,
          kind: 'reading',
          // The first is already loaded.
          loadable: index > 0,
        })),
      }),
    POST: (path: string, init: { body?: Record<string, unknown> }) => {
      sent.push({ path, body: init.body ?? {} });
      if (path.endsWith('/uploads/batch')) {
        return reply({
          items: [
            {
              uploadId: importId,
              state: 'pending',
              upload: { url: 'https://storage.invalid', headers: {} },
            },
          ],
        });
      }
      if (path.endsWith('/complete')) return reply({ state: 'verified' });
      if (path.endsWith('/activate')) return reply({ assetId: importId });
      if (path.endsWith('/rights')) return reply({ grantId: importId });
      return reply({ importId, replayed: false });
    },
  } as unknown as ReturnType<typeof createApi>;
  const run = (existing: string | null) =>
    importCurriculumPackage(
      client,
      {},
      {
        operationId: importId,
        source,
        importId: existing,
        attemptId: 'attempt',
        transfer: () => Promise.resolve(),
      },
    );
  assert.deepEqual(await run(null), { importId, loaded: 2, skipped: 1 });
  const first = sent.splice(0);
  const paths = first.map(({ path }) => path);
  assert.ok(
    paths.indexOf('/api/v1/curriculum/plan-imports') <
      paths.indexOf(
        '/api/v1/curriculum/plan-imports/{importId}/content-batches',
      ),
  );
  assert.deepEqual(
    first.find(({ path }) => path.endsWith('/plan-imports'))?.body[
      'replacedAssetKeys'
    ],
    ['m1-l1-reading', 'm1-l1-worksheet', 'm1-l2-plan-template'],
  );
  await run(null);
  assert.deepEqual(sent.splice(0), first);
  // A plan that is already imported is not imported again.
  await run(importId);
  assert.ok(!sent.some(({ path }) => path.endsWith('/plan-imports')));
});

const same = { added: [], changed: [], removed: [] };
const check: CurriculumPlanCheck = {
  valid: true,
  problemCount: 0,
  problems: [],
  warnings: [],
  disposition: 'new',
  importId: null,
  changes: null,
};

void test('the check lists every problem, or says what the import will do', async () => {
  const source = await readCurriculumPackage(zip());
  const view = render(
    <PackageCheckResult
      source={{ ...source, problems: ['a.pdf is empty.'] }}
      check={{
        ...check,
        valid: false,
        problemCount: 2,
        problems: [
          { path: 'title', message: 'Too short' },
          { path: 'revision', message: 'The revision must be 1' },
        ],
      }}
    />,
  );
  assert.ok(view.getByText(/3 problems to fix/));
  assert.ok(view.getByText('a.pdf is empty.'));
  assert.ok(view.getByText('title: Too short.'));
  assert.ok(view.getByText('revision: The revision must be 1.'));
  view.rerender(
    <PackageCheckResult
      source={source}
      check={{
        ...check,
        disposition: 'revise',
        changes: {
          courses: same,
          modules: same,
          lessons: { ...same, changed: ['one', 'two'] },
          assets: same,
        },
      }}
    />,
  );
  assert.ok(view.getByText(/new draft version of courses you already/));
  assert.ok(view.getByText('Lessons: 2 changed.'));
  assert.ok(view.getAllByText(/Rights: Written for SHCU/).length);
});

void test('teachers see how the lessons spread over sessions', () => {
  const lesson = {
    lessonId: 'one',
    title: 'Read the Air Quality Index',
    unitTitle: 'Know your air',
    required: true,
    objectives: [],
    teacherGuide: null,
    facilitatorGuide: null,
    staffFiles: [],
    revision: null,
    activities: [],
  };
  const view = render(
    <SessionPlans
      content={{
        editable: false,
        course: {
          language: 'en',
          description: null,
          audience: null,
          prerequisites: null,
          minutes: null,
          recommendedCredits: null,
          aiAssisted: null,
        },
        items: [lesson],
        deliveryPlans: [
          { mode: 'self_paced', minutes: 300, sessions: [] },
          {
            mode: 'blended',
            minutes: 90,
            sessions: [
              {
                title: 'First evening',
                minutes: 60,
                place: 'room',
                lessonIds: ['one'],
              },
            ],
          },
        ],
      }}
    />,
  );
  assert.ok(view.getByText(/^Session plan: Blended/));
  assert.ok(
    view.getByText('60 minutes · In the room · Read the Air Quality Index'),
  );
  assert.ok(view.getByText('About 1 hour 30 minutes in all.'));
  assert.equal(view.queryByText(/Self-paced/), null);
});

void test('writing curriculum says which school or program is missing', () => {
  assert.equal(curriculumSchoolNeeded('one', 0), undefined);
  assert.match(curriculumSchoolNeeded('', 2) ?? '', /Choose one/);
  assert.match(
    curriculumSchoolNeeded('', 0) ?? '',
    /add one under Operations on the organization page/,
  );
});
