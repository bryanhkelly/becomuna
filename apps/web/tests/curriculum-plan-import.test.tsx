import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, afterEach, test } from 'node:test';
import { MemoryRouter } from 'react-router-dom';
import { installTestDom } from './dom.js';
import {
  ContentLoader,
  DiscardImport,
  ImportedPlanSummary,
} from '../src/components/curriculum-imported-plan.js';
import { CourseReleases } from '../src/components/curriculum-course-release.js';
import type { createApi } from '../src/lib/api.js';
import {
  contentSelectionProblem,
  importCurriculumPlan,
  loadCurriculumContent,
  type CurriculumPlanImport,
} from '../src/lib/curriculum-plan-import.js';

const dom = installTestDom();
const dialogPrototype = dom.window.HTMLDialogElement.prototype;
dialogPrototype.showModal = function showModal(this: HTMLDialogElement) {
  this.setAttribute('open', '');
};
dialogPrototype.close = function close(this: HTMLDialogElement) {
  this.removeAttribute('open');
};
// jsdom has no layout; the content table only needs the observer to exist.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
const { cleanup, fireEvent, render, waitFor, within } =
  await import('@testing-library/react');
afterEach(cleanup);
after(() => dom.window.close());

const id = (digit: number) => `${digit}2345678-1234-4234-8234-123456789abc`;
// The worked example that curriculum authors start from, as the API describes
// it once its video is loaded, with one more file that no activity holds.
const example = JSON.parse(
  readFileSync(
    new URL(
      '../../../scripts/shcu/curriculum/example-air-quality/plan.json',
      import.meta.url,
    ),
    'utf8',
  ),
) as {
  packageKey: string;
  title: string;
  revision: number;
  lessons: { activities: { assetKeys: string[] }[] }[];
  assets: {
    key: string;
    title: string;
    kind: CurriculumPlanImport['content'][number]['kind'];
  }[];
  courses: {
    key: string;
    title: string;
    deliveryPlans: {
      key: string;
      mode: CurriculumPlanImport['courses'][number]['deliveryPlans'][number]['mode'];
      sessions: unknown[];
      requiredAssetKeys: string[];
      optionalAssetKeys: string[];
    }[];
  }[];
};
const activities = example.lessons.flatMap((lesson) => lesson.activities);
const content = [
  ...example.assets.map(({ key, title, kind }) => {
    const loaded = kind === 'video';
    const placements = activities.filter(({ assetKeys }) =>
      assetKeys.includes(key),
    ).length;
    return {
      assetKey: key,
      title,
      kind,
      staffOnly: false,
      state: loaded ? ('loaded' as const) : ('planned' as const),
      loadable: !loaded,
      placementCount: placements,
      linkedPlacementCount: loaded ? placements : 0,
    };
  }),
  {
    assetKey: 'leader-guide',
    title: 'Leader guide',
    kind: 'guide' as const,
    staffOnly: true,
    state: 'planned' as const,
    loadable: false,
    placementCount: 0,
    linkedPlacementCount: 0,
  },
];
const plan: CurriculumPlanImport = {
  importId: id(1),
  packageKey: example.packageKey,
  title: example.title,
  revision: example.revision,
  planDigest: 'a'.repeat(64),
  createdAt: '2026-12-23T18:00:00.000Z',
  sourceRightsCurrent: true,
  content,
  courses: example.courses.map((course) => ({
    key: course.key,
    courseId: id(2),
    courseVersionId: id(3),
    title: course.title,
    state: 'draft',
    unitCount: 1,
    lessonCount: example.lessons.length,
    activityCount: activities.length,
    assignmentCount: 1,
    assessmentCount: 1,
    release: {
      contentDigest: 'b'.repeat(64),
      ready: false,
      review: 'none',
      reviewedAt: null,
      blockers: content
        .filter(({ assetKey }) =>
          course.deliveryPlans[0]!.requiredAssetKeys.includes(assetKey),
        )
        .map(({ assetKey, title }) => ({
          assetKey,
          title,
          reason: 'not_loaded' as const,
        })),
    },
    deliveryPlans: course.deliveryPlans.map((delivery) => ({
      key: delivery.key,
      mode: delivery.mode,
      sessionCount: delivery.sessions.length,
      requiredCount: delivery.requiredAssetKeys.length,
      requiredLoaded: 0,
      optionalCount: delivery.optionalAssetKeys.length,
      optionalLoaded: 1,
    })),
  })),
};
const handout = plan.content[0]!;
const pdf = () => new File(['air'], 'air.pdf', { type: 'application/pdf' });

/** Answers each command, recording what was sent. */
function fakeClient(failImport?: string) {
  const sent: { path: string; body: Record<string, unknown> }[] = [];
  let uploads = 0;
  const POST = (path: string, init: { body?: Record<string, unknown> }) => {
    sent.push({ path, body: init.body ?? {} });
    const reply = (data: unknown) => Promise.resolve({ data });
    if (path.endsWith('/uploads/batch')) {
      uploads += 1;
      return reply({
        items: [
          {
            uploadId: id(uploads + 3),
            state: 'pending',
            upload: { url: 'https://storage.invalid', headers: {} },
          },
        ],
      });
    }
    if (path.endsWith('/complete')) return reply({ state: 'verified' });
    if (path.endsWith('/activate')) return reply({ assetId: id(uploads + 3) });
    if (path.endsWith('/rights')) return reply({ grantId: id(9) });
    if (path.endsWith('/plan-imports')) {
      return failImport
        ? Promise.resolve({
            error: { code: failImport, message: 'No.', correlationId: 'c' },
          })
        : reply({ importId: plan.importId, replayed: false });
    }
    return reply({ contentImportId: id(8), contentCount: 1, replayed: false });
  };
  return { client: { POST } as unknown as ReturnType<typeof createApi>, sent };
}

void test('importing confirms rights with a key that follows the file, so a retry is a replay', async () => {
  const { client, sent } = fakeClient();
  const input = { operationId: id(7), assetId: id(6) };
  await importCurriculumPlan(client, {}, input);
  await importCurriculumPlan(client, {}, input);
  assert.deepEqual(sent[0], sent[2]);
  assert.deepEqual(sent[1]?.body, {
    operationId: id(7),
    uploadId: id(6),
    rightsGrantId: id(9),
  });
  for (const code of ['conflict', 'conflict_revision']) {
    await assert.rejects(
      importCurriculumPlan(fakeClient(code).client, {}, input),
      /after it was checked/,
    );
  }
});

void test('loading content uploads each file, then a list pinned to the plan', async () => {
  const { client, sent } = fakeClient();
  const transferred: Blob[] = [];
  await loadCurriculumContent(
    client,
    {},
    {
      operationId: id(7),
      plan,
      selection: [{ item: handout, file: pdf() }],
      batchId: 'attempt-1',
      transfer: (_target, file) => {
        transferred.push(file);
        return Promise.resolve();
      },
    },
  );
  assert.equal(transferred.length, 2);
  const list = JSON.parse(await transferred[1]!.text()) as {
    planDigest: string;
    batchKey: string;
    assets: Record<string, unknown>[];
  };
  assert.equal(list.planDigest, plan.planDigest);
  assert.equal(list.batchKey, 'batch-attempt-1');
  assert.equal(list.assets[0]?.['assetKey'], 'm1-l1-reading');
  assert.equal(list.assets[0]?.['assetId'], id(4));
  assert.match(String(list.assets[0]?.['digest']), /^[a-f0-9]{64}$/);
  assert.equal(sent.at(-1)?.body['uploadId'], id(5));
});

void test('files that cannot be loaded are refused before any upload', async () => {
  assert.match(contentSelectionProblem([]) ?? '', /at least one/);
  const image = new File(['x'], 'x.png', { type: 'image/png' });
  const selection = [{ item: handout, file: image }];
  assert.match(contentSelectionProblem(selection) ?? '', /PDF/);
  assert.equal(contentSelectionProblem([{ item: handout, file: pdf() }]), null);
  const { client, sent } = fakeClient();
  await assert.rejects(
    loadCurriculumContent(
      client,
      {},
      {
        operationId: id(7),
        plan,
        selection,
        batchId: 'attempt-2',
        transfer: () => Promise.resolve(),
      },
    ),
    /PDF/,
  );
  assert.equal(sent.length, 0);
});

void test('an import shows its drafts, progress and content without claiming publication', () => {
  const opened: string[] = [];
  const view = render(
    <MemoryRouter>
      <ImportedPlanSummary
        plan={plan}
        onOpenFile={(key) => opened.push(key)}
        courseHref={(course) => `/curriculum/${course}`}
      />
    </MemoryRouter>,
  );
  assert.ok(view.getByText(/private drafts until you review/));
  fireEvent.click(
    view.getByRole('button', { name: 'Open Air quality explainer video' }),
  );
  assert.deepEqual(opened, ['m1-l1-video']);
  assert.equal(
    view.queryByRole('button', {
      name: 'Open What the Air Quality Index tells you',
    }),
    null,
  );
  assert.ok(view.getByText('Example: Air quality basics'));
  assert.ok(view.getByText('Leader guide (staff only)'));
  assert.ok(view.getByText('0 of 3 loaded'));
  assert.ok(view.getByText('Loaded'));
  assert.equal(view.getAllByText('Planned').length, 4);
});

void test('content loads only after a file is chosen and its rights are confirmed', async () => {
  const loads: string[][] = [];
  const view = render(
    <ContentLoader
      plan={plan}
      pending={false}
      step=""
      onLoad={(selection) =>
        loads.push(selection.map(({ item }) => item.assetKey))
      }
    />,
  );
  const button = view.getByRole('button', {
    name: 'Load content',
  }) as HTMLButtonElement;
  assert.equal(button.disabled, true);
  await view.findByRole('checkbox');
  // Three files are still to load; the guide has no place and is explained.
  await waitFor(() =>
    assert.equal(view.container.querySelectorAll('input[type=file]').length, 3),
  );
  assert.ok(view.getByText(/1 planned item cannot be loaded/));
  fireEvent.change(view.container.querySelector('input[type=file]')!, {
    target: { files: [pdf()] },
  });
  assert.equal(button.disabled, true);
  fireEvent.click(view.getByRole('checkbox'));
  assert.equal(button.disabled, false);
  fireEvent.click(button);
  assert.deepEqual(loads, [['m1-l1-reading']]);
});

void test('a course is approved after confirmation, published only once approved, and reviewed again when it changes', () => {
  const course = plan.courses[0]!;
  const calls: string[] = [];
  const show = (
    release: Partial<typeof course.release>,
    state: typeof course.state = 'draft',
  ) => (
    <CourseReleases
      courses={[
        { ...course, state, release: { ...course.release, ...release } },
      ]}
      pending={false}
      onReview={(_course, decision) => calls.push(decision)}
      onPublish={() => calls.push('publish')}
    />
  );
  const view = render(show({}));
  const button = (name: string) =>
    view.queryByRole('button', { name }) as HTMLButtonElement | null;
  assert.ok(view.getByText('Not ready'));
  assert.ok(
    view.getByText(
      'What the Air Quality Index tells you is required and not loaded.',
    ),
  );
  assert.equal(view.queryAllByRole('button').length, 0);

  const ready = { ready: true, blockers: [], contentDigest: 'c'.repeat(64) };
  view.rerender(show(ready));
  assert.equal(button('Publish Example: Air quality basics'), null);
  assert.equal(button('Approve Example: Air quality basics')!.disabled, true);
  fireEvent.click(view.getByRole('checkbox'));
  fireEvent.click(button('Approve Example: Air quality basics')!);
  assert.deepEqual(calls, ['approved']);

  view.rerender(show({ ...ready, review: 'approved' }));
  assert.equal(button('Approve Example: Air quality basics'), null);
  fireEvent.click(button('Publish Example: Air quality basics')!);
  assert.deepEqual(calls, ['approved', 'publish']);

  // Changed content clears the confirmation and withdraws the publish action.
  view.rerender(
    show({ ...ready, review: 'outdated', contentDigest: 'd'.repeat(64) }),
  );
  assert.ok(view.getByText(/changed after the last review/));
  assert.equal(button('Publish Example: Air quality basics'), null);
  assert.equal(button('Approve Example: Air quality basics')!.disabled, true);

  view.rerender(show({ ...ready, review: 'approved' }, 'published'));
  assert.ok(view.getByText('Published'));
  assert.equal(view.queryAllByRole('button').length, 0);
});

void test('an import is discarded after confirmation, and not once a course is published', async () => {
  let discards = 0;
  const show = (state: 'draft' | 'published') => (
    <DiscardImport
      plan={{ ...plan, courses: [{ ...plan.courses[0]!, state }] }}
      pending={false}
      onDiscard={() => (discards += 1)}
    />
  );
  const view = render(show('draft'));
  fireEvent.click(view.getByRole('button', { name: 'Discard import' }));
  const dialog = await view
    .findByRole('alertdialog')
    .catch(() => view.findByRole('dialog'));
  assert.match(dialog.textContent ?? '', /cannot be undone/);
  assert.equal(discards, 0);
  fireEvent.click(
    within(dialog).getByRole('button', { name: 'Discard import' }),
  );
  assert.equal(discards, 1);
  view.rerender(show('published'));
  assert.equal(view.queryByRole('button', { name: 'Discard import' }), null);
});
