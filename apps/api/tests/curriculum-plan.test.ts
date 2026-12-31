import assert from 'node:assert/strict';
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
  describesCourse,
  reviewCurriculumPlan,
  unloadableRequiredContent,
  validateCurriculumPlan,
} from '../src/modules/programs/curriculum-plan.js';
import { compileCurriculumScaffold } from '../src/modules/programs/curriculum-scaffold.js';
import {
  examplePlan,
  twoCoursePlan,
} from './integration/support/curriculum-package.js';

const ORGANIZATION = '12345678-1234-4234-8234-123456789abc';
/** The worked example that curriculum authors start from. */
const example = examplePlan();
const readAqi = 'm1-l1-read-the-aqi';

void test('validates shared lessons and distinct delivery requirements without content', () => {
  const plan = twoCoursePlan();
  assert.equal(plan.courses.length, 2);
  assert.equal(plan.lessons.length, 2);
  assert.equal(plan.assets.length, 6);
});

void test('rejects duplicate stable keys and missing references', () => {
  const duplicate = twoCoursePlan();
  duplicate.assets.push({ ...duplicate.assets[0]! });
  assert.throws(() => validateCurriculumPlan(duplicate), /Duplicate key/);
  const missing = twoCoursePlan();
  missing.modules[0]!.lessonKeys.push('missing');
  assert.throws(() => validateCurriculumPlan(missing), /Unknown reference/);
});

void test('rejects incompatible delivery requirements and live self-paced sessions', () => {
  const overlapping = twoCoursePlan();
  overlapping.courses[0]!.deliveryPlans[0]!.optionalAssetKeys.push(
    'm1-l1-reading',
  );
  assert.throws(() => validateCurriculumPlan(overlapping), /both required/);
  const live = twoCoursePlan();
  live.courses[0]!.deliveryPlans[0]!.mode = 'self_paced';
  assert.throws(() => validateCurriculumPlan(live), /cannot define live/);
});

void test('rejects unsupported schema and untrusted extra fields', () => {
  assert.throws(() =>
    validateCurriculumPlan({ ...twoCoursePlan(), schemaVersion: 'unknown' }),
  );
  assert.throws(() =>
    validateCurriculumPlan({
      ...twoCoursePlan(),
      publicationState: 'published',
    }),
  );
});

void test('previews scaffold, replay and revision without authority or writes', () => {
  const original = twoCoursePlan();
  const first = previewCurriculumImport(original);
  assert.equal(first.disposition, 'scaffold');
  assert.deepEqual(first.changes.courses.added, [
    'air-quality-basics',
    'smoke-day-planning',
  ]);
  assert.equal(first.authorityVerified, false);
  assert.equal(first.publicationAuthorized, false);
  assert.equal(
    previewCurriculumImport(original, original).disposition,
    'replay',
  );
  const revised = { ...original, revision: 2, title: 'Revised' };
  revised.lessons[0]!.title = 'Revised lesson';
  const update = previewCurriculumImport(revised, twoCoursePlan());
  assert.equal(update.disposition, 'revise');
  assert.deepEqual(update.changes.lessons.changed, [readAqi]);
  assert.deepEqual(update.changes.assets.changed, []);
  assert.throws(
    () =>
      previewCurriculumImport(
        { ...twoCoursePlan(), title: 'Conflict' },
        twoCoursePlan(),
      ),
    /Conflicting plan revision/,
  );
  assert.throws(
    () =>
      previewCurriculumImport(twoCoursePlan(), {
        ...twoCoursePlan(),
        revision: 2,
      }),
    /Stale plan revision/,
  );
});

void test('matches incremental content to the exact plan without asserting rights', () => {
  const plan = twoCoursePlan();
  const batch = {
    schemaVersion: 'curriculum-content-batch/v1',
    packageKey: plan.packageKey,
    planRevision: plan.revision,
    planDigest: previewCurriculumImport(plan).planDigest,
    batchKey: 'batch-1',
    assets: [
      {
        assetKey: 'm1-l1-video',
        kind: 'video',
        assetId: '12345678-1234-4234-8234-123456789abc',
        digest: 'a'.repeat(64),
        rightsGrantId: '22345678-1234-4234-8234-123456789abc',
      },
    ],
  };
  const preview = previewCurriculumContentBatch(batch, plan);
  assert.deepEqual(preview.untouchedAssetKeys, [
    'm1-l1-reading',
    'm1-l1-worksheet',
    'm1-l2-plan-template',
    'leader-guide',
    'slides',
  ]);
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
  // The example's lessons and files, repeated as eight modules of three
  // lessons that six courses share.
  const copies = Array.from({ length: 24 }, (_, index) => index);
  const rename = (key: string, copy: number) => `c${copy}-${key}`;
  const lessons = copies.map((copy) => {
    const { activities, ...lesson } =
      example.lessons[copy % example.lessons.length]!;
    return {
      ...lesson,
      key: rename(lesson.key, copy),
      assetKeys: example.assets.map(({ key }) => rename(key, copy)),
      activities: activities!.map((activity) => ({
        ...activity,
        assetKeys: activity.assetKeys.map((key) => rename(key, copy)),
      })),
    };
  });
  const modules = Array.from({ length: 8 }, (_, index) => ({
    key: `unit-${index + 1}`,
    title: `Unit ${index + 1}`,
    lessonKeys: lessons.slice(index * 3, index * 3 + 3).map(({ key }) => key),
  }));
  const courseKeys = Array.from({ length: 6 }, (_, index) => `course-${index}`);
  const plan = {
    ...example,
    modules,
    lessons,
    assets: [
      ...copies.flatMap((copy) =>
        example.assets.map((asset) => ({
          ...asset,
          key: rename(asset.key, copy),
        })),
      ),
      ...courseKeys.map((key) => ({
        key: `${key}-guide`,
        title: 'Course guide',
        kind: 'guide',
      })),
    ],
    courses: courseKeys.map((key, index) => ({
      key,
      title: key,
      moduleKeys: modules.map((module) => module.key),
      lessonKeys: index
        ? modules.map((module) => module.lessonKeys[0]!)
        : lessons.map((lesson) => lesson.key),
      grading: example.courses[0]!.grading,
      assetKeys: [`${key}-guide`],
      deliveryPlans: [
        {
          key: 'self-paced',
          mode: 'self_paced',
          sessions: [],
          requiredAssetKeys: [`${key}-guide`],
          optionalAssetKeys: [],
        },
      ],
    })),
  };
  const preview = previewCurriculumImport(plan);
  assert.equal(preview.changes.courses.added.length, 6);
  assert.equal(preview.changes.lessons.added.length, 24);
  assert.equal(preview.changes.assets.added.length, 24 * 4 + 6);
  // A course cannot require a file of a lesson it does not teach.
  plan.courses[1]!.deliveryPlans[0]!.requiredAssetKeys.push(
    rename('m1-l1-reading', 1),
  );
  assert.throws(() => validateCurriculumPlan(plan), /Unknown reference/);
});

void test('compiles scoped draft identities and separates activities from assets', () => {
  const plan = twoCoursePlan();
  const publisher = ORGANIZATION;
  const first = compileCurriculumScaffold(plan, publisher);
  assert.equal(first.structurallyComplete, true);
  assert.equal(first.persisted, false);
  assert.equal(first.publicationAuthorized, false);
  assert.deepEqual(compileCurriculumScaffold(plan, publisher), first);
  const c1 = first.candidates[0]!;
  const c2 = first.candidates[1]!;
  const lesson = c1.units[0]!.lessons[1]!;
  assert.equal(lesson.activities.length, 3);
  assert.ok(lesson.activities.every(({ assetId }) => assetId === null));
  assert.deepEqual(lesson.plannedAssetKeys, plan.lessons[1]!.assetKeys);
  // The lesson both courses teach is a separate draft in each.
  assert.equal(c2.units[0]!.lessons[0]!.title, lesson.title);
  assert.notEqual(lesson.id, c2.units[0]!.lessons[0]!.id);
  // Two courses, three lessons and ten activities.
  assert.equal(first.externalRefs.length, 15);
  assert.equal(
    new Set(first.externalRefs.map((ref) => ref.externalKey)).size,
    15,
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
  const incomplete = compileCurriculumScaffold(
    {
      ...plan,
      lessons: plan.lessons.map((item) => ({ ...item, activities: undefined })),
    },
    publisher,
  );
  assert.equal(incomplete.structurallyComplete, false);
  assert.equal(incomplete.blockers.length, 3);
  assert.equal(
    incomplete.candidates[0]!.units[0]!.lessons[0]!.activities.length,
    0,
  );
  plan.lessons[0]!.activities![0]!.assetKeys.push('unknown');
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
      assert.equal(credential, 'session-credential');
      assert.equal(operationId, 'operation');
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
    'session-credential',
    'operation',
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
  const plan = twoCoursePlan();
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
        assetKey: 'm1-l1-video',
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
      assert.equal(credential, 'session-credential');
      assert.equal(operationId, 'operation');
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
      'session-credential',
      'operation',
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
  const plan = twoCoursePlan();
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
          inventory: receipt.inventory.map(() => receipt.inventory[0]),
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
    plan.assets.map(() => 'loaded'),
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
  assert.equal(view.courses[0]!.deliveryPlans[0]!.requiredLoaded, 3);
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
    ['rights_lapsed', ...plan.assets.slice(1).map(() => 'placement_missing')],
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
      await service.scaffold('session-credential', {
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
  const plan = twoCoursePlan();

  const field = await refusal(() => Promise.resolve({ ...plan, title: '' }));
  assert.equal(field.statusCode, 422);
  assert.ok(field.details?.fields?.['title']);

  const reference = await refusal(() =>
    Promise.resolve({ ...plan, assets: plan.assets.slice(1) }),
  );
  assert.equal(reference.statusCode, 422);
  assert.match(reference.message, /m1-l1-reading/);

  const activity = await refusal(() =>
    Promise.resolve({
      ...plan,
      lessons: plan.lessons.map((lesson) => ({
        ...lesson,
        activities: undefined,
      })),
    }),
  );
  assert.match(activity.message, /Lesson m1-l1-read-the-aqi has none/);

  // Every problem comes back at once, each with its place in the plan.
  const several = await refusal(() =>
    Promise.resolve({
      ...plan,
      title: '',
      modules: [
        {
          ...plan.modules[0],
          lessonKeys: [...plan.lessons.map(({ key }) => key), 'l9'],
        },
      ],
      assets: plan.assets.slice(1),
    }),
  );
  assert.deepEqual(Object.keys(several.details?.fields ?? {}), [
    'title',
    'lessons.0.assetKeys.0',
    'modules.0.lessonKeys.2',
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
  // The example's first activity as this kind, with these files, in a plan
  // that requires slides.
  const withActivity = (kind: string, assetKeys: string[]) => {
    const base = twoCoursePlan();
    const [course] = base.courses;
    const [delivery] = course!.deliveryPlans;
    return validateCurriculumPlan({
      ...base,
      lessons: base.lessons.map((lesson, index) =>
        index
          ? lesson
          : {
              ...lesson,
              activities: lesson.activities!.map((activity, place) =>
                place ? activity : { ...activity, kind, assetKeys },
              ),
            },
      ),
      courses: [
        {
          ...course!,
          deliveryPlans: [
            {
              ...delivery!,
              requiredAssetKeys: ['slides'],
              optionalAssetKeys: [],
            },
          ],
        },
      ],
    });
  };
  assert.deepEqual(
    unloadableRequiredContent(withActivity('practice', ['slides'])),
    [],
  );
  assert.match(
    unloadableRequiredContent(withActivity('reading', ['slides'])).join(),
    /reading activity read in lesson m1-l1-read-the-aqi cannot hold a presentation/,
  );
  assert.match(
    unloadableRequiredContent(withActivity('practice', [])).join(),
    /Course air-quality-basics requires slides, but none of its activities holds it/,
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

void test('a staff file is no learner file, may be required, and needs no activity', () => {
  const [first, second] = example.lessons;
  const [course] = example.courses;
  const [onsite, ...others] = course!.deliveryPlans;
  const plan = (staffAssetKeys: string[]) => ({
    ...example,
    lessons: [
      { ...first!, staffAssetKeys, facilitatorGuide: 'Open the room.' },
      second!,
    ],
    assets: [
      ...example.assets,
      { key: 'answers', title: 'Answers', kind: 'guide' as const },
    ],
    courses: [
      {
        ...course!,
        deliveryPlans: [
          {
            ...onsite!,
            requiredAssetKeys: [...onsite!.requiredAssetKeys, 'answers'],
          },
          ...others,
        ],
      },
    ],
  });
  const good = reviewCurriculumPlan(plan(['answers']));
  assert.deepEqual([good.problems, good.warnings], [[], []]);
  const [lesson] = compileCurriculumScaffold(plan(['answers']), ORGANIZATION)
    .candidates[0]!.units[0]!.lessons;
  assert.deepEqual(lesson?.staffAssetKeys, ['answers']);
  assert.equal(lesson.facilitatorGuide, 'Open the room.');
  assert.ok(!lesson.plannedAssetKeys.includes('answers'));
  assert.ok(
    lesson.activities.every(
      (activity) => !activity.plannedAssetKeys.includes('answers'),
    ),
  );
  // Another lesson's learner file is refused too, not only this lesson's.
  const shared = reviewCurriculumPlan(plan(['answers', second!.assetKeys[0]!]));
  assert.deepEqual(
    shared.problems.map((problem) => problem.path),
    ['lessons.0.staffAssetKeys.1'],
  );
  assert.match(shared.problems[0]!.message, /learner file of lesson/);
  assert.match(
    reviewCurriculumPlan(plan(['missing'])).problems[0]!.message,
    /Unknown reference/,
  );
});

void test('carries instructions and teacher guides, and keeps the digest of plans without them', () => {
  const compiled = compileCurriculumScaffold(example, ORGANIZATION);
  const [scaffolded] = compiled.candidates[0]!.units[0]!.lessons;
  const [written] = example.lessons;
  assert.ok(written?.teacherGuide);
  assert.equal(scaffolded?.teacherGuide, written.teacherGuide);
  assert.ok(written.activities?.[0]?.instructions);
  assert.equal(
    scaffolded?.activities[0]?.instructions,
    written.activities[0].instructions,
  );
  const plain = {
    ...example,
    lessons: example.lessons.map((lesson) => ({
      ...lesson,
      teacherGuide: undefined,
      assignments: undefined,
      assessments: undefined,
      activities: lesson.activities!.map((activity) => ({
        ...activity,
        instructions: undefined,
        link: undefined,
      })),
    })),
    courses: example.courses.map((course) => ({
      ...course,
      grading: undefined,
    })),
  };
  assert.doesNotMatch(
    JSON.stringify(compileCurriculumScaffold(plain, ORGANIZATION)),
    /"instructions"|"teacherGuide"|"link"|"assignments"|"assessments"|"grading"|"itemBank"/,
  );
  assert.throws(() =>
    validateCurriculumPlan({
      ...example,
      lessons: [
        { ...written, teacherGuide: 'x'.repeat(20_001) },
        ...example.lessons.slice(1),
      ],
    }),
  );
});

void test('a course says whom it is for, which lessons are optional and what each question checks', () => {
  const [first, second] = example.lessons;
  const [course] = example.courses;
  const quiz = first!.assessments![0]!;
  const described = (
    objectives: number[],
    {
      mode = 'blended' as const,
      language = 'es',
    }: {
      mode?: 'blended' | 'onsite';
      language?: string;
    } = {},
  ) => ({
    ...example,
    lessons: [
      {
        ...first!,
        assessments: [
          {
            ...quiz,
            questions: quiz.questions.map((asked, index) =>
              index ? asked : { ...asked, explanation: 'Why.', objectives },
            ),
          },
        ],
      },
      { ...second!, required: false },
    ],
    courses: [
      {
        ...course!,
        language,
        details: { audience: 'Adults', minutes: 600, aiAssisted: false },
        deliveryPlans: [
          {
            ...course!.deliveryPlans[0]!,
            mode,
            minutes: 600,
            sessions: course!.deliveryPlans[0]!.sessions.map((session) => ({
              ...session,
              place: 'room' as const,
            })),
          },
        ],
      },
    ],
  });
  const good = reviewCurriculumPlan(described([1]));
  assert.deepEqual(good.problems, []);
  assert.ok(describesCourse(good.plan!));
  assert.ok(!describesCourse(validateCurriculumPlan(example)));

  const compile = (plan: unknown) =>
    compileCurriculumScaffold(plan, ORGANIZATION).candidates[0]!;
  const compiled = compile(described([1]));
  const lessons = compiled.units.flatMap((unit) => unit.lessons);
  assert.equal(compiled.language, 'es');
  assert.deepEqual(
    lessons.map((lesson) => lesson.required),
    [undefined, false],
  );
  const asked = lessons[0]!.assessments![0]!.items[0]!;
  assert.deepEqual(asked.objectives, [1]);
  assert.equal(asked.scoringKey.explanation, 'Why.');
  // Learners get the prompt while they answer, so it says nothing of either.
  assert.ok(!JSON.stringify(asked.prompt).includes('Why.'));
  // English is what a course is without a language, so saying it is no change.
  assert.equal(compile(described([1], { language: 'en' })).language, undefined);
  // Goals belong to the lesson. Naming others does not make a new question.
  const moved = described([1]);
  moved.lessons[0]!.assessments![0]!.questions[0]!.objectives = undefined;
  const [unnamed] = compile(moved).units[0]!.lessons[0]!.assessments![0]!.items;
  assert.equal(unnamed!.itemVersionId, asked.itemVersionId);

  const paths = (plan: unknown) =>
    reviewCurriculumPlan(plan).problems.map((problem) => problem.path);
  const at = 'lessons.0.assessments.0.questions.0.objectives';
  assert.deepEqual(paths(described([1, 1, 51])), [`${at}.1`, `${at}.2`]);
  assert.deepEqual(paths(described([1], { language: 'Spanish' })), [
    'courses.0.language',
  ]);
  assert.ok(
    paths(described([1], { mode: 'onsite' })).includes(
      'courses.0.deliveryPlans.0.sessions.0.place',
    ),
  );
});
