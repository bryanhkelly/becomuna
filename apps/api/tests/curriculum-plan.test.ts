import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { Database } from '../src/foundation/database.js';
import { ApiError } from '../src/foundation/errors.js';
import {
  createCurriculumCommandService,
  curriculumPlanImportView,
  parseNativeCurriculumPlan,
} from '../src/modules/programs/curriculum-command-service.js';
import {
  previewCurriculumContentBatch,
  previewCurriculumImport,
} from '../src/modules/programs/curriculum-import-preview.js';
import {
  prepareManagedCurriculumScaffold,
  verifyManagedCurriculumBatch,
  type CurriculumContentVerifier,
} from '../src/modules/programs/curriculum-managed-import.js';
import {
  reviewCurriculumPlan,
  unloadableRequiredContent,
  validateCurriculumPlan,
} from '../src/modules/programs/curriculum-plan.js';
import { compileCurriculumScaffold } from '../src/modules/programs/curriculum-scaffold.js';

function fixture() {
  const delivery = {
    key: 'onsite-plan',
    mode: 'onsite',
    sessions: [
      { key: 's1', title: 'Session', minutes: 90, lessonKeys: ['l1'] },
    ],
    requiredAssetKeys: ['slides'],
    optionalAssetKeys: ['video'],
  };
  return {
    schemaVersion: 'curriculum-plan/v1',
    packageKey: 'example',
    revision: 1,
    title: 'Example curriculum',
    modules: [{ key: 'm1', title: 'Module', lessonKeys: ['l1'] }],
    lessons: [
      {
        key: 'l1',
        title: 'Lesson',
        objectives: ['Explain the concept'],
        assetKeys: ['slides', 'video'],
      },
    ],
    assets: [
      { key: 'slides', title: 'Slides', kind: 'presentation' },
      { key: 'video', title: 'Video', kind: 'video' },
    ],
    courses: [
      {
        key: 'c1',
        title: 'Course',
        moduleKeys: ['m1'],
        deliveryPlans: [delivery],
      },
      {
        key: 'c2',
        title: 'Second course',
        moduleKeys: ['m1'],
        deliveryPlans: [
          {
            key: 'self-paced',
            mode: 'self_paced',
            sessions: [],
            requiredAssetKeys: ['video'],
            optionalAssetKeys: ['slides'],
          },
        ],
      },
    ],
  };
}

/** The worked example that curriculum authors start from. */
const example = validateCurriculumPlan(
  JSON.parse(
    readFileSync(
      new URL(
        '../../../scripts/shcu/curriculum/example-air-quality/plan.json',
        import.meta.url,
      ),
      'utf8',
    ),
  ),
);

void test('validates shared lessons and distinct delivery requirements without content', () => {
  const plan = validateCurriculumPlan(fixture());
  assert.equal(plan.courses.length, 2);
  assert.equal(plan.lessons.length, 1);
  assert.equal(plan.assets.length, 2);
});

void test('rejects duplicate stable keys and missing references', () => {
  const duplicate = fixture();
  duplicate.assets.push({ ...duplicate.assets[0]! });
  assert.throws(() => validateCurriculumPlan(duplicate), /Duplicate key/);
  const missing = fixture();
  missing.modules[0]!.lessonKeys.push('missing');
  assert.throws(() => validateCurriculumPlan(missing), /Unknown reference/);
});

void test('rejects incompatible delivery requirements and live self-paced sessions', () => {
  const overlapping = fixture();
  overlapping.courses[0]!.deliveryPlans[0]!.optionalAssetKeys.push('slides');
  assert.throws(() => validateCurriculumPlan(overlapping), /both required/);
  const live = fixture();
  live.courses[0]!.deliveryPlans[0]!.mode = 'self_paced';
  assert.throws(() => validateCurriculumPlan(live), /cannot define live/);
});

void test('rejects unsupported schema and untrusted extra fields', () => {
  assert.throws(() =>
    validateCurriculumPlan({ ...fixture(), schemaVersion: 'unknown' }),
  );
  assert.throws(() =>
    validateCurriculumPlan({ ...fixture(), publicationState: 'published' }),
  );
});

void test('previews scaffold, replay and revision without authority or writes', () => {
  const original = fixture();
  const first = previewCurriculumImport(original);
  assert.equal(first.disposition, 'scaffold');
  assert.deepEqual(first.changes.courses.added, ['c1', 'c2']);
  assert.equal(first.authorityVerified, false);
  assert.equal(first.publicationAuthorized, false);
  assert.equal(
    previewCurriculumImport(original, original).disposition,
    'replay',
  );
  const revised = { ...original, revision: 2, title: 'Revised' };
  revised.lessons[0]!.title = 'Revised lesson';
  const update = previewCurriculumImport(revised, fixture());
  assert.equal(update.disposition, 'revise');
  assert.deepEqual(update.changes.lessons.changed, ['l1']);
  assert.deepEqual(update.changes.assets.changed, []);
  assert.throws(
    () =>
      previewCurriculumImport({ ...fixture(), title: 'Conflict' }, fixture()),
    /Conflicting plan revision/,
  );
  assert.throws(
    () => previewCurriculumImport(fixture(), { ...fixture(), revision: 2 }),
    /Stale plan revision/,
  );
});

void test('matches incremental content to the exact plan without asserting rights', () => {
  const plan = fixture();
  const batch = {
    schemaVersion: 'curriculum-content-batch/v1',
    packageKey: plan.packageKey,
    planRevision: plan.revision,
    planDigest: previewCurriculumImport(plan).planDigest,
    batchKey: 'batch-1',
    assets: [
      {
        assetKey: 'video',
        kind: 'video',
        assetId: '12345678-1234-4234-8234-123456789abc',
        digest: 'a'.repeat(64),
        rightsGrantId: '22345678-1234-4234-8234-123456789abc',
      },
    ],
  };
  const preview = previewCurriculumContentBatch(batch, plan);
  assert.deepEqual(preview.untouchedAssetKeys, ['slides']);
  assert.equal(preview.bytesVerified, false);
  assert.equal(preview.rightsVerified, false);
  assert.equal(preview.publicationAuthorized, false);
  assert.throws(
    () => previewCurriculumContentBatch(batch, { ...plan, revision: 2 }),
    /exact plan revision/,
  );
  assert.throws(
    () =>
      previewCurriculumContentBatch(
        { ...batch, assets: [{ ...batch.assets[0], kind: 'audio' }] },
        plan,
      ),
    /mismatched kind/,
  );
  assert.throws(
    () =>
      previewCurriculumContentBatch(
        { ...batch, assets: [...batch.assets, ...batch.assets] },
        plan,
      ),
    /Duplicate content batch/,
  );
});

void test('supports a full portfolio of shared lessons and course-specific assets', () => {
  const modules = Array.from({ length: 8 }, (_, index) => ({
    key: `m${index + 1}`,
    title: `Module ${index + 1}`,
    lessonKeys: Array.from(
      { length: 3 },
      (_, lesson) => `m${index + 1}-l${lesson + 1}`,
    ),
  }));
  const lessons = modules.flatMap((module) =>
    module.lessonKeys.map((key) => ({
      key,
      title: key,
      objectives: ['Demonstrate understanding'],
      assetKeys: Array.from({ length: 20 }, (_, index) => `${key}-a${index}`),
    })),
  );
  const assets = lessons.flatMap((lesson) =>
    lesson.assetKeys.map((key) => ({ key, title: key, kind: 'reading' })),
  );
  const courses = Array.from({ length: 6 }, (_, index) => {
    const key = `course-${index + 1}`;
    const courseAsset = `${key}-guide`;
    assets.push({ key: courseAsset, title: 'Course guide', kind: 'guide' });
    return {
      key,
      title: key,
      moduleKeys: modules.map((module) => module.key),
      lessonKeys:
        index === 0
          ? lessons.map((lesson) => lesson.key)
          : modules.map((module) => module.lessonKeys[0]!),
      assetKeys: [courseAsset],
      deliveryPlans: [
        {
          key: 'self-paced',
          mode: 'self_paced',
          sessions: [],
          requiredAssetKeys: [courseAsset],
          optionalAssetKeys: [],
        },
      ],
    };
  });
  const plan = {
    schemaVersion: 'curriculum-plan/v1',
    packageKey: 'synthetic-portfolio',
    revision: 1,
    title: 'Synthetic curriculum portfolio',
    modules,
    lessons,
    assets,
    courses,
  };
  const preview = previewCurriculumImport(plan);
  assert.equal(preview.changes.courses.added.length, 6);
  assert.equal(preview.changes.lessons.added.length, 24);
  assert.equal(preview.changes.assets.added.length, 486);
  courses[1]!.deliveryPlans[0]!.requiredAssetKeys.push('m1-l2-a0');
  assert.throws(() => validateCurriculumPlan(plan), /Unknown reference/);
});

void test('compiles scoped draft identities and separates activities from assets', () => {
  const base = fixture();
  const plan = {
    ...base,
    lessons: base.lessons.map((lesson) => ({
      ...lesson,
      activities: [
        {
          key: 'watch',
          title: 'Watch instructional video',
          kind: 'video',
          assetKeys: ['video'],
        },
      ],
    })),
  };
  const publisher = '12345678-1234-4234-8234-123456789abc';
  const first = compileCurriculumScaffold(plan, publisher);
  assert.equal(first.structurallyComplete, true);
  assert.equal(first.persisted, false);
  assert.equal(first.publicationAuthorized, false);
  assert.deepEqual(compileCurriculumScaffold(plan, publisher), first);
  const c1 = first.candidates[0]!;
  const c2 = first.candidates[1]!;
  const lesson = c1.units[0]!.lessons[0]!;
  assert.equal(lesson.activities.length, 1);
  assert.equal(lesson.activities[0]!.assetId, null);
  assert.deepEqual(lesson.plannedAssetKeys, ['slides', 'video']);
  assert.notEqual(lesson.id, c2.units[0]!.lessons[0]!.id);
  assert.equal(first.externalRefs.length, 6);
  assert.equal(
    new Set(first.externalRefs.map((ref) => ref.externalKey)).size,
    6,
  );
  for (const ref of first.externalRefs) {
    assert.equal(
      [ref.courseVersionId, ref.lessonId, ref.activityId].filter(Boolean)
        .length,
      1,
    );
  }
  const next = compileCurriculumScaffold({ ...plan, revision: 2 }, publisher);
  assert.equal(next.candidates[0]!.courseId, c1.courseId);
  assert.notEqual(next.candidates[0]!.courseVersionId, c1.courseVersionId);
  const other = compileCurriculumScaffold(
    plan,
    '22345678-1234-4234-8234-123456789abc',
  );
  assert.notEqual(other.candidates[0]!.courseId, c1.courseId);
  const incomplete = compileCurriculumScaffold(base, publisher);
  assert.equal(incomplete.structurallyComplete, false);
  assert.equal(incomplete.blockers.length, 2);
  assert.equal(
    incomplete.candidates[0]!.units[0]!.lessons[0]!.activities.length,
    0,
  );
  plan.lessons[0]!.activities[0]!.assetKeys.push('unknown');
  assert.throws(
    () => compileCurriculumScaffold(plan, publisher),
    /Unknown reference/,
  );
});

void test('compiles the managed source with its verified publisher scope', async () => {
  const organizationId = '12345678-1234-4234-8234-123456789abc';
  const uploadId = '22345678-1234-4234-8234-123456789abc';
  const sourceDigest = 'a'.repeat(64);
  const source = example;
  const files = {
    readCurriculumManifest(
      credential: string,
      operationId: string,
      requestedUpload: string,
    ) {
      assert.equal(credential, 'fixture-credential');
      assert.equal(operationId, 'fixture-operation');
      assert.equal(requestedUpload, uploadId);
      return Promise.resolve({
        assetId: uploadId,
        organizationId,
        sourceDigest,
        data: source,
      });
    },
  };
  const prepared = await prepareManagedCurriculumScaffold(
    files,
    'fixture-credential',
    'fixture-operation',
    uploadId,
  );
  assert.equal(prepared.sourceAssetId, uploadId);
  assert.equal(prepared.sourceDigest, sourceDigest);
  assert.deepEqual(
    prepared.compiled,
    compileCurriculumScaffold(source, organizationId),
  );
  assert.equal(prepared.compiled.persisted, false);
});

void test('reverifies managed content against the pinned batch and publisher', async () => {
  const plan = fixture();
  const organizationId = '12345678-1234-4234-8234-123456789abc';
  const uploadId = '22345678-1234-4234-8234-123456789abc';
  const assetId = '32345678-1234-4234-8234-123456789abc';
  const digest = 'b'.repeat(64);
  const batch = {
    schemaVersion: 'curriculum-content-batch/v1',
    packageKey: plan.packageKey,
    planRevision: plan.revision,
    planDigest: previewCurriculumImport(plan).planDigest,
    batchKey: 'verified-batch',
    assets: [
      {
        assetKey: 'video',
        kind: 'video',
        assetId,
        digest,
        rightsGrantId: '42345678-1234-4234-8234-123456789abc',
      },
    ],
  };
  const files: CurriculumContentVerifier = {
    readCurriculumManifest() {
      return Promise.resolve({
        assetId: uploadId,
        organizationId,
        sourceDigest: 'a'.repeat(64),
        data: batch,
      });
    },
    verifyCurriculumContent(credential, operationId, expected) {
      assert.equal(credential, 'fixture-credential');
      assert.equal(operationId, 'fixture-operation');
      assert.equal(expected.assetId, assetId);
      assert.equal(expected.organizationId, organizationId);
      assert.equal(expected.digest, digest);
      assert.equal(expected.maximumBytes, 100 * 1024 * 1024);
      return Promise.resolve({
        assetId,
        organizationId,
        digest,
        byteSize: 1024,
        contentType: 'video/mp4',
      });
    },
  };
  const verify = (service: CurriculumContentVerifier) =>
    verifyManagedCurriculumBatch(
      service,
      'fixture-credential',
      'fixture-operation',
      uploadId,
      plan,
    );
  const result = await verify(files);
  assert.equal(result.verifiedBytes, 1024);
  assert.equal(result.bytesVerified, true);
  assert.equal(result.rightsVerified, false);
  assert.equal(result.persisted, false);
  assert.equal(result.publicationAuthorized, false);
  await assert.rejects(
    verify({
      ...files,
      async verifyCurriculumContent(...args) {
        const verified = await files.verifyCurriculumContent(...args);
        return { ...verified, digest: 'c'.repeat(64) };
      },
    }),
    /does not match/,
  );
  await assert.rejects(
    verify({
      ...files,
      async verifyCurriculumContent(...args) {
        const verified = await files.verifyCurriculumContent(...args);
        return { ...verified, contentType: 'text/html' };
      },
    }),
    /does not match/,
  );
});

void test('native readback must match its immutable plan digest and import identity', () => {
  const plan = fixture();
  const importId = '12345678-1234-4234-8234-123456789abc';
  const receipt = {
    importId,
    publisherId: '22345678-1234-4234-8234-123456789abc',
    packageKey: plan.packageKey,
    revision: plan.revision,
    planDigest: previewCurriculumImport(plan).planDigest,
    plan,
    sourceRightsCurrent: true,
    inventory: plan.assets.map((asset) => ({
      assetKey: asset.key,
      kind: asset.kind,
      assetId: null,
      digest: null,
      batchImportId: null,
      receiptPresent: false,
      managedActivationVerified: false,
      rightsCurrent: false,
      expectedPlacements: 0,
      linkedPlacements: 0,
      nativePlacementComplete: false,
      bytesReverified: false,
      editorialApproved: false,
      loadable: false,
    })),
    createdAt: '2026-12-23T18:00:00.123456+00:00',
    courses: plan.courses.map((course, index) => ({
      key: course.key,
      courseId: `5234567${index}-1234-4234-8234-123456789abc`,
      courseVersionId: `6234567${index}-1234-4234-8234-123456789abc`,
      title: course.title,
      state: 'draft',
      unitCount: 1,
      lessonCount: 1,
      activityCount: 1,
    })),
    publicationAuthorized: false,
    releaseBlocked: true,
  };
  assert.equal(parseNativeCurriculumPlan(receipt, importId).importId, importId);
  assert.throws(
    () =>
      parseNativeCurriculumPlan(
        { ...receipt, plan: { ...plan, title: 'Substituted' } },
        importId,
      ),
    /lineage mismatch/,
  );
  assert.throws(
    () => parseNativeCurriculumPlan(receipt, receipt.publisherId),
    /lineage mismatch/,
  );
  assert.throws(() =>
    parseNativeCurriculumPlan(
      { ...receipt, publicationAuthorized: true },
      importId,
    ),
  );
  assert.throws(
    () => parseNativeCurriculumPlan({ ...receipt, inventory: [] }, importId),
    /inventory incomplete/,
  );
  assert.throws(
    () =>
      parseNativeCurriculumPlan(
        {
          ...receipt,
          inventory: [receipt.inventory[0], receipt.inventory[0]],
        },
        importId,
      ),
    /inventory mismatch/,
  );
  const releases = receipt.courses.map((course, index) => ({
    course_version_id: course.courseVersionId,
    content_digest: 'e'.repeat(64),
    ready: index === 0,
    blockers:
      index === 0
        ? []
        : [
            { assetKey: null, reason: 'plan_rights_lapsed' },
            { assetKey: plan.assets[0]!.key, reason: 'not_loaded' },
          ],
    review_decision: index === 0 ? 'approved' : null,
    review_current: false,
    reviewed_at: index === 0 ? '2026-12-23T19:00:00.5+00:00' : null,
  }));
  const fulfilled = {
    ...receipt,
    inventory: receipt.inventory.map((item) => ({
      ...item,
      assetId: '32345678-1234-4234-8234-123456789abc',
      digest: 'c'.repeat(64),
      batchImportId: '42345678-1234-4234-8234-123456789abc',
      receiptPresent: true,
      managedActivationVerified: true,
      rightsCurrent: true,
      expectedPlacements: 1,
      linkedPlacements: 1,
      nativePlacementComplete: true,
    })),
  };
  const view = curriculumPlanImportView(
    parseNativeCurriculumPlan(fulfilled, importId),
    releases,
  );
  assert.deepEqual(
    view.content.map((item) => item.state),
    ['loaded', 'loaded'],
  );
  assert.deepEqual(view.courses[0]!.release, {
    contentDigest: 'e'.repeat(64),
    ready: true,
    review: 'outdated',
    reviewedAt: '2026-12-23T19:00:00.500Z',
    blockers: [],
  });
  assert.equal(view.courses[1]!.release.review, 'none');
  assert.deepEqual(view.courses[1]!.release.blockers, [
    { assetKey: null, title: null, reason: 'plan_rights_lapsed' },
    {
      assetKey: plan.assets[0]!.key,
      title: plan.assets[0]!.title,
      reason: 'not_loaded',
    },
  ]);
  const reviewed = (row: object) =>
    curriculumPlanImportView(parseNativeCurriculumPlan(fulfilled, importId), [
      { ...releases[0]!, review_current: true, ...row },
      releases[1]!,
    ]).courses[0]!.release.review;
  assert.equal(reviewed({}), 'approved');
  assert.equal(reviewed({ review_decision: 'rejected' }), 'rejected');
  // A course the database did not report on is a fault, never "ready".
  assert.throws(() =>
    curriculumPlanImportView(
      parseNativeCurriculumPlan(fulfilled, importId),
      [],
    ),
  );
  assert.equal(view.createdAt, '2026-12-23T18:00:00.123Z');
  assert.equal(view.courses[0]!.deliveryPlans[0]!.requiredLoaded, 1);
  const lapsed = curriculumPlanImportView(
    parseNativeCurriculumPlan(
      {
        ...fulfilled,
        inventory: fulfilled.inventory.map((item, index) =>
          index === 0
            ? { ...item, rightsCurrent: false }
            : { ...item, linkedPlacements: 0, nativePlacementComplete: false },
        ),
      },
      importId,
    ),
    releases,
  );
  assert.deepEqual(
    lapsed.content.map((item) => item.state),
    ['rights_lapsed', 'placement_missing'],
  );
  assert.equal(lapsed.courses[0]!.deliveryPlans[0]!.requiredLoaded, 0);
  assert.throws(
    () => parseNativeCurriculumPlan({ ...receipt, courses: [] }, importId),
    /courses mismatch/,
  );
  assert.throws(() =>
    parseNativeCurriculumPlan(
      {
        ...fulfilled,
        inventory: fulfilled.inventory.map((item) => ({
          ...item,
          bytesReverified: true,
        })),
      },
      importId,
    ),
  );
});

void test('an unusable plan file is refused with its reason before any write', async () => {
  const id = '12345678-1234-4234-8234-123456789abc';
  const database = new Proxy({} as Database, {
    get() {
      assert.fail('A refused plan must not open a transaction');
    },
  });
  const refusal = async (read: () => Promise<unknown>) => {
    const service = createCurriculumCommandService(database, {
      readCurriculumManifest: async () => ({
        assetId: id,
        organizationId: id,
        sourceDigest: 'a'.repeat(64),
        data: await read(),
      }),
      verifyCurriculumContent: () => assert.fail('No content to verify'),
    });
    try {
      await service.scaffold('fixture-credential', {
        operationId: id,
        uploadId: id,
        rightsGrantId: id,
      });
    } catch (error) {
      assert.ok(error instanceof ApiError);
      return error;
    }
    return assert.fail('The plan was accepted');
  };
  const plan = fixture();

  const field = await refusal(() => Promise.resolve({ ...plan, title: '' }));
  assert.equal(field.statusCode, 422);
  assert.ok(field.details?.fields?.['title']);

  const reference = await refusal(() =>
    Promise.resolve({ ...plan, assets: plan.assets.slice(1) }),
  );
  assert.equal(reference.statusCode, 422);
  assert.match(reference.message, /slides/);

  const activity = await refusal(() => Promise.resolve(plan));
  assert.match(activity.message, /Lesson l1 has none/);

  // Every problem comes back at once, each with its place in the plan.
  const several = await refusal(() =>
    Promise.resolve({
      ...plan,
      title: '',
      modules: [{ ...plan.modules[0], lessonKeys: ['l1', 'l9'] }],
      assets: plan.assets.slice(1),
    }),
  );
  assert.deepEqual(Object.keys(several.details?.fields ?? {}), [
    'title',
    'lessons.0.assetKeys.0',
    'modules.0.lessonKeys.1',
  ]);
  assert.match(several.message, /2 more problems found/);

  const json = await refusal(() => Promise.reject(new SyntaxError('bad')));
  assert.equal(json.statusCode, 422);

  // A storage failure is not the author's mistake.
  const storage = await refusal(() => Promise.reject(new Error('offline')));
  assert.equal(storage.statusCode, 503);
  assert.doesNotMatch(storage.message, /offline/);
});

void test('finds required content that could never load, and leaves optional content alone', () => {
  const withActivity = (kind: string, assetKeys: string[]) => {
    const base = fixture();
    return validateCurriculumPlan({
      ...base,
      courses: base.courses.slice(0, 1),
      lessons: base.lessons.map((lesson) => ({
        ...lesson,
        activities: [{ key: 'a1', title: 'Activity', kind, assetKeys }],
      })),
    });
  };
  assert.deepEqual(
    unloadableRequiredContent(withActivity('practice', ['slides'])),
    [],
  );
  assert.match(
    unloadableRequiredContent(withActivity('reading', ['slides'])).join(),
    /reading activity a1 in lesson l1 cannot hold a presentation/,
  );
  assert.match(
    unloadableRequiredContent(withActivity('practice', [])).join(),
    /Course c1 requires slides, but none of its activities holds it/,
  );
});

void test('reviewing a plan separates what stops an import from what its author should know', () => {
  assert.deepEqual(reviewCurriculumPlan(example).problems, []);
  const spare = reviewCurriculumPlan({
    ...example,
    lessons: [...example.lessons, { ...example.lessons[1], key: 'spare' }],
    assets: [...example.assets, { key: 'extra', title: 'X', kind: 'image' }],
  });
  assert.deepEqual(spare.problems, []);
  assert.deepEqual(
    spare.warnings.map((warning) => warning.message),
    [
      'No course uses lesson spare',
      'extra can never be loaded: no activity holds it',
    ],
  );
});

void test('an activity holds one https link beside its instructions', () => {
  const [first, ...rest] = example.lessons;
  const withLink = (link: string) => ({
    ...example,
    lessons: [
      {
        ...first!,
        activities: first!.activities!.map((activity, index) =>
          index === 0 ? { ...activity, link } : activity,
        ),
      },
      ...rest,
    ],
  });
  const [activity] = compileCurriculumScaffold(
    withLink('https://example.org/a'),
    '12345678-1234-4234-8234-123456789abc',
  ).candidates[0]!.units[0]!.lessons[0]!.activities;
  assert.equal(activity?.link, 'https://example.org/a');
  assert.ok(activity.instructions);
  for (const link of [
    'http://example.org',
    'javascript:alert(1)',
    'https://a b',
    '',
  ]) {
    assert.deepEqual(
      reviewCurriculumPlan(withLink(link)).problems.map(({ path }) => path),
      ['lessons.0.activities.0.link'],
    );
  }
});

void test('carries instructions and teacher guides, and keeps the digest of plans without them', () => {
  const base = fixture();
  const lesson = {
    ...base.lessons[0]!,
    activities: [{ key: 'a1', title: 'Talk', kind: 'other', assetKeys: [] }],
  };
  const plain = { ...base, lessons: [lesson] };
  const plan = {
    ...base,
    lessons: [
      {
        ...lesson,
        teacherGuide: 'Allow ten minutes.',
        activities: [{ ...lesson.activities[0]!, instructions: 'Discuss.' }],
      },
    ],
  };
  const compiled = compileCurriculumScaffold(
    plan,
    '12345678-1234-4234-8234-123456789abc',
  );
  const [scaffolded] = compiled.candidates[0]!.units[0]!.lessons;
  assert.equal(scaffolded?.teacherGuide, 'Allow ten minutes.');
  assert.equal(scaffolded?.activities[0]?.instructions, 'Discuss.');
  assert.doesNotMatch(
    JSON.stringify(
      compileCurriculumScaffold(plain, '12345678-1234-4234-8234-123456789abc'),
    ),
    /instructions|teacherGuide|"link"/,
  );
  assert.throws(() =>
    validateCurriculumPlan({
      ...plan,
      lessons: [{ ...plan.lessons[0]!, teacherGuide: 'x'.repeat(20_001) }],
    }),
  );
});
