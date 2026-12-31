import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { FileStorage } from '../../../src/modules/files/storage.js';
import {
  validateCurriculumPlan,
  type CurriculumPlan,
} from '../../../src/modules/programs/curriculum-plan.js';
import type { AppOptions, DisposableApi } from './disposable-api.js';

const PACKAGE = new URL(
  '../../../../../scripts/shcu/curriculum/example-air-quality/',
  import.meta.url,
);
const packageFile = (name: string) => readFileSync(new URL(name, PACKAGE));

/** The worked example that curriculum authors start from, as they upload it. */
export const examplePlanBytes = packageFile('plan.json');
/** The same plan, read afresh so a test can change its copy. */
export const examplePlan = (): CurriculumPlan =>
  validateCurriculumPlan(JSON.parse(examplePlanBytes.toString()));

/** The five community class packages: their folders, and their plans as they
 * are uploaded. */
export const communityClasses = [
  'shcu-ai-everyday',
  'shcu-air-health-ambassadors',
  'shcu-diabetes-management',
  'shcu-emergency-preparedness',
  'shcu-small-business',
] as const;
export const communityClassPlan = (name: (typeof communityClasses)[number]) =>
  packageFile(`../${name}/plan.json`);
export const communityClassPlans = communityClasses.map(communityClassPlan);

export interface PlannedFile {
  assetKey: string;
  bytes: Buffer;
  contentType: string;
}

/** The files of a package folder. An optional one may have none yet. */
export function packageFiles(name: string): PlannedFile[] {
  const map = JSON.parse(
    packageFile(`../${name}/content-map.json`).toString(),
  ) as { content: { assetKey: string; file: string | null }[] };
  return map.content.flatMap(({ assetKey, file }) =>
    file
      ? [
          {
            assetKey,
            bytes: packageFile(`../${name}/${file}`),
            contentType: 'text/html',
          },
        ]
      : [],
  );
}

/** The files that come with the example. Its optional video has none yet. */
export const exampleFiles = () => packageFiles('example-air-quality');

/**
 * The example with a second course that teaches only its second lesson, so
 * the two share that lesson and its files. A video, a leader guide and slides
 * are optional; the slides sit in a reading activity, which cannot hold them.
 */
export function twoCoursePlan(): CurriculumPlan {
  const plan = examplePlan();
  const [first, second] = plan.lessons;
  const [course] = plan.courses;
  const [onsite] = course!.deliveryPlans;
  const holding = (
    lesson: CurriculumPlan['lessons'][number],
    extra: Record<string, string[]>,
  ) => ({
    ...lesson,
    assetKeys: [
      ...new Set([...lesson.assetKeys, ...Object.values(extra).flat()]),
    ],
    activities: lesson.activities!.map((activity) => ({
      ...activity,
      assetKeys: [...activity.assetKeys, ...(extra[activity.key] ?? [])],
    })),
  });
  const again = first!.activities!.find(({ key }) => key === 'watch')!;
  return validateCurriculumPlan({
    ...plan,
    lessons: [
      holding(first!, { read: ['leader-guide', 'slides'] }),
      holding(
        {
          ...second!,
          assetKeys: [...second!.assetKeys, ...again.assetKeys],
          activities: [...second!.activities!, again],
        },
        { discuss: ['leader-guide'] },
      ),
    ],
    assets: [
      ...plan.assets,
      { key: 'leader-guide', title: 'Leader guide', kind: 'guide' },
      { key: 'slides', title: 'Slides', kind: 'presentation' },
    ],
    courses: [
      {
        ...course!,
        deliveryPlans: [
          {
            ...onsite!,
            optionalAssetKeys: [
              ...onsite!.optionalAssetKeys,
              'leader-guide',
              'slides',
            ],
          },
        ],
      },
      {
        key: 'smoke-day-planning',
        title: 'Example: Smoke-day planning',
        moduleKeys: course!.moduleKeys,
        lessonKeys: [second!.key],
        grading: course!.grading,
        deliveryPlans: [
          {
            key: 'self-paced',
            mode: 'self_paced',
            sessions: [],
            requiredAssetKeys: ['m1-l2-plan-template'],
            optionalAssetKeys: ['m1-l1-video', 'leader-guide'],
          },
        ],
      },
    ],
  });
}

/** Private storage that holds the bytes a test puts there, and a scanner. */
export function curriculumStore() {
  const location = 'https://storage.test/';
  const stored = new Map<string, { bytes: Buffer; contentType: string }>();
  const fileStorage: FileStorage = {
    key: (object) => `${object.organizationId}/${object.assetId}`,
    createUpload: (object) => ({
      url: location + object.sha256,
      headers: { 'Content-Type': object.contentType },
      expiresInSeconds: 180,
    }),
    createDownload: (object) => location + object.sha256,
    deleteAbandonedObject: () => Promise.resolve(),
    verifyUpload: (object) => {
      const found = stored.get(object.sha256);
      return found?.bytes.length === object.size &&
        found.contentType === object.contentType
        ? Promise.resolve()
        : Promise.reject(new Error('Stored object mismatch'));
    },
  };
  const options: Pick<AppOptions, 'fileStorage' | 'fileScanner'> = {
    fileStorage,
    fileScanner: {
      scan: (object) =>
        Promise.resolve({
          provider: 'test-scanner',
          reference: 'test-receipt',
          sha256: object.sha256,
          verdict: 'clean',
        }),
    },
  };
  const at = (url: string) => stored.get(url.slice(location.length));
  // The API reads stored JSON over HTTP; only this address is answered here.
  const realFetch = globalThis.fetch;
  return {
    options,
    hold(bytes: Buffer, contentType: string) {
      const digest = createHash('sha256').update(bytes).digest('hex');
      stored.set(digest, { bytes, contentType });
      return digest;
    },
    /** The same, for the shared document builder. */
    serve(bytes: Uint8Array, contentType: string) {
      this.hold(Buffer.from(bytes), contentType);
    },
    /** The bytes behind a download address the API gave out. */
    open: (url: string) => at(url)?.bytes,
    start() {
      globalThis.fetch = (input, init) => {
        const url = input instanceof Request ? input.url : String(input);
        if (!url.startsWith(location)) return realFetch(input, init);
        const object = at(url);
        return Promise.resolve(
          object
            ? new Response(new Uint8Array(object.bytes), {
                headers: {
                  'content-type': object.contentType,
                  'content-length': String(object.bytes.length),
                },
              })
            : new Response(null, { status: 404 }),
        );
      };
    },
    stop() {
      globalThis.fetch = realFetch;
    },
  };
}

/**
 * The imported courses whose records do not say what their plan says, read
 * straight from the database. Files, activities and guides have their own.
 */
export const coursesUnlikeTheirPlan = (
  database: Pick<DisposableApi['database'], 'read'>,
) =>
  database.read(
    `SELECT coalesce(string_agg(c.value->>'courseVersionId',','),'')
       FROM curriculum_imports i
       CROSS JOIN LATERAL jsonb_array_elements(i.report->'compiled'->'candidates') c
      WHERE i.format='curriculum-plan/v1' AND i.state='imported'
        AND becomuna_auth.course_version_plan((c.value->>'courseVersionId')::uuid) IS DISTINCT FROM
          (c.value-'itemBank'-'code'-'plannedAssetKeys')||jsonb_build_object('units',(
            SELECT jsonb_agg(u.value||jsonb_build_object('lessons',(
                SELECT jsonb_agg(l.value-'plannedAssetKeys'-'activities'-'teacherGuide'-'facilitatorGuide'-'staffAssetKeys' ORDER BY l.ordinality)
                  FROM jsonb_array_elements(u.value->'lessons') WITH ORDINALITY l)) ORDER BY u.ordinality)
              FROM jsonb_array_elements(c.value->'units') WITH ORDINALITY u))`,
  );

export interface ManagedFile {
  uploadId: string;
  digest: string;
  rightsGrantId: string;
}

/** What someone importing curriculum does in one organization, as a client. */
export function curriculumAuthor(
  { client }: Pick<DisposableApi, 'client'>,
  store: ReturnType<typeof curriculumStore>,
  {
    organizationId,
    operationId,
  }: Record<'organizationId' | 'operationId', string>,
) {
  const headers = { 'X-Becomuna-Organization': organizationId };
  const query = { operationId };

  /** Upload and activate a file, then confirm instruction rights to it. */
  const upload = async (
    bytes: Buffer,
    contentType: string,
    { rights = true }: { rights?: boolean } = {},
  ): Promise<ManagedFile> => {
    const digest = store.hold(bytes, contentType);
    const begun = await client.POST('/api/v1/files/uploads/batch', {
      headers,
      body: {
        operationId,
        files: [
          {
            contentType,
            size: bytes.length,
            sha256: digest,
            idempotencyKey: `curriculum-${randomUUID()}`,
          },
        ],
      },
    });
    const uploadId = begun.data?.items[0]?.uploadId ?? '';
    const target = { headers, params: { path: { operationId, uploadId } } };
    await client.POST(
      '/api/v1/operations/{operationId}/files/uploads/{uploadId}/complete',
      target,
    );
    const activated = await client.POST(
      '/api/v1/operations/{operationId}/files/uploads/{uploadId}/activate',
      target,
    );
    assert.equal(
      activated.data?.assetId,
      uploadId,
      JSON.stringify(begun.error ?? activated.error),
    );
    return {
      uploadId,
      digest,
      rightsGrantId: rights ? await grantRights(uploadId) : randomUUID(),
    };
  };
  const grantRights = async (assetId: string) => {
    const granted = await client.POST('/api/v1/curriculum/rights', {
      headers,
      body: {
        operationId,
        assetId,
        idempotencyKey: `curriculum-rights-${assetId}`,
      },
    });
    assert.ok(granted.data, JSON.stringify(granted.error));
    return granted.data.grantId;
  };
  const uploadJson = (value: unknown, options?: { rights?: boolean }) =>
    upload(Buffer.from(JSON.stringify(value)), 'application/json', options);

  const importPlan = (file: ManagedFile, replacedAssetKeys?: string[]) =>
    client.POST('/api/v1/curriculum/plan-imports', {
      headers,
      body: {
        operationId,
        uploadId: file.uploadId,
        rightsGrantId: file.rightsGrantId,
        ...(replacedAssetKeys ? { replacedAssetKeys } : {}),
      },
    });
  const read = (importId: string) =>
    client.GET('/api/v1/curriculum/plan-imports/{importId}', {
      headers,
      params: { path: { importId }, query },
    });
  const view = async (importId: string) => {
    const found = await read(importId);
    assert.ok(found.data, JSON.stringify(found.error));
    return found.data;
  };
  /** The list that names each uploaded file for its place in the plan. */
  const batchOf = async (
    importId: string,
    batchKey: string,
    files: readonly { assetKey: string; file: ManagedFile; kind?: string }[],
  ) => {
    const plan = await view(importId);
    return uploadJson({
      schemaVersion: 'curriculum-content-batch/v1',
      packageKey: plan.packageKey,
      planRevision: plan.revision,
      planDigest: plan.planDigest,
      batchKey,
      assets: files.map(({ assetKey, file, kind }) => ({
        assetKey,
        kind:
          kind ?? plan.content.find((item) => item.assetKey === assetKey)?.kind,
        assetId: file.uploadId,
        digest: file.digest,
        rightsGrantId: file.rightsGrantId,
      })),
    });
  };
  const load = (importId: string, batch: ManagedFile) =>
    client.POST('/api/v1/curriculum/plan-imports/{importId}/content-batches', {
      headers,
      params: { path: { importId } },
      body: {
        operationId,
        uploadId: batch.uploadId,
        rightsGrantId: batch.rightsGrantId,
      },
    });
  const review = (
    importId: string,
    courseVersionId: string,
    contentDigest: string,
    decision: 'approved' | 'rejected' = 'approved',
    idempotencyKey = `curriculum-review-${randomUUID()}`,
  ) =>
    client.POST(
      '/api/v1/curriculum/plan-imports/{importId}/courses/{courseVersionId}/reviews',
      {
        headers,
        params: { path: { importId, courseVersionId } },
        body: { operationId, decision, contentDigest, idempotencyKey },
      },
    );
  const publish = (courseVersionId: string) =>
    client.POST('/api/v1/curriculum/publications', {
      headers,
      body: {
        operationId,
        courseVersionId,
        idempotencyKey: `curriculum-publish-${courseVersionId}`,
      },
    });
  return {
    headers,
    upload,
    uploadJson,
    grantRights,
    importPlan,
    read,
    view,
    batchOf,
    load,
    review,
    publish,
    check: (plan: object) =>
      client.POST('/api/v1/curriculum/plan-checks', {
        headers,
        body: { operationId, plan: plan as Record<string, unknown> },
      }),
    list: () =>
      client.GET('/api/v1/curriculum/plan-imports', {
        headers,
        params: { query },
      }),
    discard: (importId: string) =>
      client.POST('/api/v1/curriculum/plan-imports/{importId}/discard', {
        headers,
        params: { path: { importId } },
        body: { operationId },
      }),
    openFile: (importId: string, assetKey: string) =>
      client.POST(
        '/api/v1/curriculum/plan-imports/{importId}/content/{assetKey}/download',
        {
          headers,
          params: { path: { importId, assetKey } },
          body: { operationId },
        },
      ),
    /** Upload these files and load them all as one batch. */
    async loadFiles(
      importId: string,
      batchKey: string,
      files: readonly PlannedFile[],
    ) {
      const managed = [];
      for (const { assetKey, bytes, contentType } of files) {
        managed.push({ assetKey, file: await upload(bytes, contentType) });
      }
      const loaded = await load(
        importId,
        await batchOf(importId, batchKey, managed),
      );
      assert.equal(
        loaded.data?.contentCount,
        files.length,
        JSON.stringify(loaded.error),
      );
      return managed;
    },
    /** Approve a ready course as it now stands, and publish it. */
    async release(importId: string, index = 0) {
      const course = (await view(importId)).courses[index];
      assert.equal(course?.release.ready, true, JSON.stringify(course));
      const approved = await review(
        importId,
        course.courseVersionId,
        course.release.contentDigest,
      );
      assert.ok(approved.data, JSON.stringify(approved.error));
      const published = await publish(course.courseVersionId);
      assert.ok(published.data, JSON.stringify(published.error));
      return course;
    },
  };
}
