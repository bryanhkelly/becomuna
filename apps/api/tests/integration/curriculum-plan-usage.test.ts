import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import type { FileStorage } from '../../src/modules/files/storage.js';
import {
  accountMailbox,
  createAccount,
  grantAndAcceptRoles,
  offerProgram,
  openClass,
} from './support/builders.js';
import {
  disposableRun,
  startDisposableApi,
  type DisposableApi,
} from './support/disposable-api.js';

const HARBOR = {
  organizationId: 'f1000000-0000-4000-8000-000000000001',
  operationId: 'f1000000-0000-4000-8000-000000000006',
  staffId: 'f1000000-0000-4000-8000-000000000026',
};
const PACKAGE = new URL(
  '../../../../scripts/shcu/curriculum/example-air-quality/',
  import.meta.url,
);
const packageFile = (name: string) => readFileSync(new URL(name, PACKAGE));

interface Plan {
  packageKey: string;
  title: string;
  lessons: { teacherGuide: string; objectives: string[] }[];
  assets: { key: string; kind: string }[];
}
interface ContentMap {
  content: { assetKey: string; file: string | null }[];
}

void test(
  'The example curriculum package goes from upload to a published course, into a class, and a learner reads its instructions, opens its files and completes an activity; a revision of the plan then reaches only a class that has not started',
  disposableRun,
  async () => {
    const stored = new Map<string, Buffer>();
    const location = 'https://storage.test/';
    const fileStorage: FileStorage = {
      key: (object) => `${object.organizationId}/${object.assetId}`,
      createUpload: (object) => ({
        url: location + object.sha256,
        headers: { 'Content-Type': object.contentType },
        expiresInSeconds: 180,
      }),
      createDownload: (object) => location + object.sha256,
      deleteAbandonedObject: () => Promise.resolve(),
      verifyUpload: (object) =>
        stored.get(object.sha256)?.length === object.size
          ? Promise.resolve()
          : Promise.reject(new Error('Stored object mismatch')),
    };
    // The API reads stored JSON over HTTP; only this address is answered here.
    const realFetch = globalThis.fetch;
    globalThis.fetch = (input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      if (!url.startsWith(location)) return realFetch(input, init);
      const bytes = stored.get(url.slice(location.length));
      return Promise.resolve(
        bytes
          ? new Response(new Uint8Array(bytes), {
              headers: {
                'content-type': 'application/json',
                'content-length': String(bytes.length),
              },
            })
          : new Response(null, { status: 404 }),
      );
    };
    const mailbox = accountMailbox();
    let api: DisposableApi | undefined;
    try {
      api = await startDisposableApi({
        database: 'becomuna_test_curriculum_plan_usage',
        poolMax: 2,
        app: {
          fileStorage,
          fileScanner: {
            scan: (object) =>
              Promise.resolve({
                provider: 'fixture-scanner',
                reference: 'fixture-receipt',
                sha256: object.sha256,
                verdict: 'clean',
              }),
          },
          ...mailbox.options,
        },
      });
      const { client, credentials } = api;

      const { organizationId, operationId, staffId } = HARBOR;
      const headers = { 'X-Becomuna-Organization': organizationId };
      // Importing needs the registrar role for the whole organization.
      await grantAndAcceptRoles(api, {
        organizationId,
        grantor: 'staff-a',
        grantee: 'staff-a',
        personId: staffId,
        grants: [
          {
            assignmentId: randomUUID(),
            roleCode: 'registrar',
            scopeKind: 'organization',
            scopeId: organizationId,
          },
        ],
      });

      const upload = async (bytes: Buffer, contentType: string) => {
        const digest = createHash('sha256').update(bytes).digest('hex');
        stored.set(digest, bytes);
        const begun = await client.POST('/api/v1/files/uploads/batch', {
          headers,
          body: {
            operationId,
            files: [
              {
                contentType,
                size: bytes.length,
                sha256: digest,
                idempotencyKey: 'usage-' + randomUUID(),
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
        assert.equal(activated.data?.assetId, uploadId);
        const granted = await client.POST('/api/v1/curriculum/rights', {
          headers,
          body: {
            operationId,
            assetId: uploadId,
            idempotencyKey: 'usage-rights-' + uploadId,
          },
        });
        assert.ok(granted.data, JSON.stringify(granted.error));
        return { uploadId, digest, rightsGrantId: granted.data.grantId };
      };
      const uploadJson = (value: unknown) =>
        upload(Buffer.from(JSON.stringify(value)), 'application/json');
      const importPlan = (
        file: { uploadId: string; rightsGrantId: string },
        replacedAssetKeys?: string[],
      ) =>
        client.POST('/api/v1/curriculum/plan-imports', {
          headers,
          body: {
            operationId,
            uploadId: file.uploadId,
            rightsGrantId: file.rightsGrantId,
            ...(replacedAssetKeys ? { replacedAssetKeys } : {}),
          },
        });
      const check = async (value: object) => {
        const { data, error } = await client.POST(
          '/api/v1/curriculum/plan-checks',
          {
            headers,
            body: { operationId, plan: value as Record<string, unknown> },
          },
        );
        assert.ok(data, JSON.stringify(error));
        return data;
      };

      const planBytes = packageFile('plan.json');
      const plan = JSON.parse(planBytes.toString()) as Plan;

      // Every problem is listed at once, before anything is uploaded.
      const broken = await check({
        ...plan,
        revision: 2,
        title: '',
        assets: plan.assets.slice(1),
      });
      assert.equal(broken.valid, false);
      assert.deepEqual(
        broken.problems.map((problem) => problem.path),
        ['title', 'lessons.0.assetKeys.0', 'revision'],
      );
      assert.match(
        (await check({ ...plan, revision: 2 })).problems[0]?.message ?? '',
        /revision must be 1/,
      );
      const clean = await check(plan);
      assert.deepEqual(
        [clean.valid, clean.disposition, clean.warnings],
        [true, 'new', []],
      );

      // Required content that could never load is refused before any import.
      const hopeless = await importPlan(
        await uploadJson({
          ...plan,
          assets: plan.assets.map((asset) =>
            asset.key === 'm1-l1-reading' ? { ...asset, kind: 'video' } : asset,
          ),
        }),
      );
      assert.equal(hopeless.response.status, 422);
      assert.match(hopeless.error?.message ?? '', /m1-l1-reading is required/);

      // A mistake found after importing is corrected by discarding the import.
      const discard = (id: string) =>
        client.POST('/api/v1/curriculum/plan-imports/{importId}/discard', {
          headers,
          params: { path: { importId: id } },
          body: { operationId },
        });
      const mistaken = await uploadJson({ ...plan, title: 'Wrong title' });
      const first = await importPlan(mistaken);
      const firstId = first.data?.importId ?? '';
      assert.equal(
        (await importPlan(await upload(planBytes, 'application/json'))).response
          .status,
        409,
      );
      assert.deepEqual((await discard(firstId)).data, {
        importId: firstId,
        replayed: false,
      });
      assert.equal((await discard(firstId)).data?.replayed, true);
      // The very same file can be imported again, as a new import.
      const again = await importPlan(mistaken);
      assert.equal(again.data?.replayed, false, JSON.stringify(again.error));
      assert.notEqual(again.data?.importId, firstId);
      assert.ok((await discard(again.data?.importId ?? '')).data);

      // The same package key is free for the corrected plan.
      const planFile = await upload(planBytes, 'application/json');
      const imported = await importPlan(planFile);
      assert.ok(imported.data, JSON.stringify(imported.error));
      const { importId } = imported.data;
      const view = async () => {
        const read = await client.GET(
          '/api/v1/curriculum/plan-imports/{importId}',
          { headers, params: { path: { importId }, query: { operationId } } },
        );
        assert.ok(read.data, JSON.stringify(read.error));
        return read.data;
      };
      const draft = await view();
      const courseVersionId = draft.courses[0]?.courseVersionId ?? '';

      // Instructions and teacher guides arrive with the drafts, and importing
      // the plan again keeps what an author changed since.
      const lessons = async () =>
        client.GET('/api/v1/curriculum/versions/{courseVersionId}/lessons', {
          headers,
          params: { path: { courseVersionId } },
        });
      const written = (await lessons()).data?.items;
      assert.deepEqual(
        written?.map((lesson) => lesson.teacherGuide),
        plan.lessons.map((lesson) => lesson.teacherGuide),
      );
      // Objectives, sessions and links from the plan are there for teachers.
      assert.deepEqual(
        written?.map((lesson) => lesson.objectives),
        plan.lessons.map((lesson) => lesson.objectives),
      );
      assert.deepEqual((await lessons()).data?.deliveryPlans, [
        {
          mode: 'onsite',
          sessions: [
            {
              title: 'Session 1: Read the air',
              minutes: 60,
              lessonIds: [written?.[0]?.lessonId],
            },
            {
              title: 'Session 2: Plan for smoke',
              minutes: 60,
              lessonIds: [written?.[1]?.lessonId],
            },
          ],
        },
      ]);
      assert.equal(
        written?.[0]?.activities[2]?.link,
        'https://www.youtube.com/watch?v=x8fcyfPhbjc',
      );
      const second = written?.[1];
      // One activity's link: unsafe addresses and a stale save are refused,
      // a link left out stays, and an empty one goes.
      const saveLink = async (
        expectedRevision: string | null,
        link?: string | null,
      ) => {
        const lesson = written?.[0];
        const saved = await client.PUT(
          '/api/v1/curriculum/lessons/{lessonId}/content',
          {
            headers,
            params: { path: { lessonId: lesson?.lessonId ?? '' } },
            body: {
              teacherGuide: lesson?.teacherGuide ?? null,
              expectedRevision,
              activities: [
                {
                  activityId: lesson?.activities[2]?.activityId ?? '',
                  instructions: lesson?.activities[2]?.instructions ?? null,
                  ...(link === undefined ? {} : { link }),
                },
              ],
            },
          },
        );
        const now = (await lessons()).data?.items[0];
        return {
          status: saved.response.status,
          revision: now?.revision ?? null,
          link: now?.activities[2]?.link,
        };
      };
      const original = written?.[0]?.activities[2]?.link ?? '';
      const token = written?.[0]?.revision ?? null;
      for (const unsafe of ['http://example.org', 'javascript:alert(1)']) {
        assert.equal((await saveLink(token, unsafe)).status, 400);
      }
      const removed = await saveLink(token, null);
      assert.deepEqual([removed.status, removed.link], [200, null]);
      assert.equal((await saveLink(token, original)).status, 409);
      const restored = await saveLink(removed.revision, original);
      const untouched = await saveLink(restored.revision);
      assert.deepEqual([untouched.status, untouched.link], [200, original]);

      const edited = await client.PUT(
        '/api/v1/curriculum/lessons/{lessonId}/content',
        {
          headers,
          params: { path: { lessonId: second?.lessonId ?? '' } },
          body: {
            teacherGuide: 'Changed by the author.',
            expectedRevision: second?.revision ?? null,
            activities: [],
          },
        },
      );
      assert.equal(edited.response.status, 200, JSON.stringify(edited.error));
      assert.equal((await importPlan(planFile)).data?.replayed, true);
      assert.equal(
        (await lessons()).data?.items[1]?.teacherGuide,
        'Changed by the author.',
      );

      // Load every file the package has. The optional video has none yet.
      const files = (
        JSON.parse(packageFile('content-map.json').toString()) as ContentMap
      ).content.flatMap(({ assetKey, file }) =>
        file ? [{ assetKey, bytes: packageFile(file) }] : [],
      );
      const assets = [];
      for (const { assetKey, bytes } of files) {
        const file = await upload(bytes, 'text/html');
        assets.push({
          assetKey,
          kind: plan.assets.find((asset) => asset.key === assetKey)?.kind,
          assetId: file.uploadId,
          digest: file.digest,
          rightsGrantId: file.rightsGrantId,
        });
      }
      const batch = await uploadJson({
        schemaVersion: 'curriculum-content-batch/v1',
        packageKey: plan.packageKey,
        planRevision: 1,
        planDigest: draft.planDigest,
        batchKey: 'first',
        assets,
      });
      const loaded = await client.POST(
        '/api/v1/curriculum/plan-imports/{importId}/content-batches',
        {
          headers,
          params: { path: { importId } },
          body: {
            operationId,
            uploadId: batch.uploadId,
            rightsGrantId: batch.rightsGrantId,
          },
        },
      );
      assert.equal(loaded.data?.contentCount, 3, JSON.stringify(loaded.error));

      const publish = async (target: string) => {
        const read = await client.GET(
          '/api/v1/curriculum/plan-imports/{importId}',
          {
            headers,
            params: { path: { importId: target }, query: { operationId } },
          },
        );
        const course = read.data?.courses[0];
        assert.equal(course?.release.ready, true, JSON.stringify(read));
        const path = {
          importId: target,
          courseVersionId: course.courseVersionId,
        };
        const approved = await client.POST(
          '/api/v1/curriculum/plan-imports/{importId}/courses/{courseVersionId}/reviews',
          {
            headers,
            params: { path },
            body: {
              operationId,
              decision: 'approved',
              contentDigest: course.release.contentDigest,
              idempotencyKey: 'usage-review',
            },
          },
        );
        assert.ok(approved.data, JSON.stringify(approved.error));
        const published = await client.POST('/api/v1/curriculum/publications', {
          headers,
          body: {
            operationId,
            courseVersionId: course.courseVersionId,
            idempotencyKey: `usage-publish-${course.courseVersionId}`,
          },
        });
        assert.ok(published.data, JSON.stringify(published.error));
        return course;
      };
      assert.match(
        (await check({ ...plan, revision: 2 })).problems[0]?.message ?? '',
        /none of its courses is published/,
      );
      await publish(importId);
      const late = await discard(importId);
      assert.equal(late.response.status, 422);
      assert.match(late.error?.message ?? '', /was published/);

      // Use it: a program, a class that adopts the course, and a learner.
      const { deploymentId } = await offerProgram(api, {
        operationId,
        title: 'Air quality basics',
        key: 'usage',
      });
      const { classId } = await openClass(api, {
        deploymentId,
        title: 'Air quality basics',
        key: 'usage',
      });
      const { classId: laterClassId } = await openClass(api, {
        deploymentId,
        title: 'Air quality basics, next month',
        key: 'usage-later',
      });
      const adopt = (inClass: string, version: string) =>
        client.POST('/api/v1/classes/{classId}/curriculum-adoptions', {
          headers,
          params: { path: { classId: inClass } },
          body: {
            courseVersionId: version,
            idempotencyKey: `usage-adopt-${inClass}-${version}`,
          },
        });
      for (const id of [classId, laterClassId]) {
        const adopted = await adopt(id, courseVersionId);
        assert.ok(adopted.data, JSON.stringify(adopted.error));
      }

      const staff = credentials.accessToken() ?? '';
      const learner = await createAccount(api, mailbox, {
        email: 'learner@example.test',
        purpose: 'personal',
        givenName: 'Grace',
        familyName: 'Hopper',
      });
      credentials.replace(learner.credential ?? '');
      const joined = await client.POST('/api/v1/class-enrollments', {
        body: {
          classId,
          personId: learner.personId,
          creditMode: 'noncredit',
          idempotencyKey: 'usage-join',
        },
      });
      assert.ok(joined.data, JSON.stringify(joined.error));

      const listed = async () => {
        const read = await client.GET(
          '/api/v1/classes/{classId}/curriculum/activities',
          { params: { path: { classId } } },
        );
        assert.ok(read.data, JSON.stringify(read.error));
        return read.data.items;
      };
      const activities = await listed();
      assert.deepEqual(
        activities.map((activity) => activity.title),
        [
          'Read: What the index tells you',
          'Watch: Air quality explainer',
          'Watch on the web: DIY air cleaner',
          'Practice: Check the air where you live',
          'Discuss: Who needs help first on a smoky day?',
          'Project: Our smoke-day plan',
        ],
      );
      assert.deepEqual(activities[0]?.configuration, {
        instructions: 'Read the page, then find the color for an index of 120.',
      });
      // A link and its instructions both reach the learner.
      assert.deepEqual(activities[2]?.configuration, {
        link: 'https://www.youtube.com/watch?v=x8fcyfPhbjc',
        instructions:
          'Watch the first five minutes. Write down the parts you would need.',
      });
      // Objectives, sessions and plan checks are for staff.
      assert.equal((await lessons()).data, undefined);
      const refused = await client.POST('/api/v1/curriculum/plan-checks', {
        headers,
        body: { operationId, plan: { ...plan } },
      });
      assert.equal(refused.response.status, 404);
      // Nor may a learner discard an import. The refusal says nothing of its
      // state, unlike the author's above.
      assert.equal((await discard(importId)).response.status, 404);
      // Learners never receive the teacher guide.
      assert.equal((await lessons()).response.status, 404);

      // Every loaded file opens, and holds the package's own bytes.
      const opened = [];
      for (const activity of activities) {
        for (const assetId of activity.assetIds) {
          const file = await client.POST(
            '/api/v1/classes/{classId}/curriculum/activities/{activityId}/files/{assetId}/download',
            {
              params: {
                path: { classId, activityId: activity.activityId, assetId },
              },
            },
          );
          assert.ok(file.data, JSON.stringify(file.error));
          opened.push(stored.get(file.data.url.slice(location.length)));
        }
      }
      assert.deepEqual(
        opened,
        files.map((file) => file.bytes),
      );

      const study = await client.POST(
        '/api/v1/class-enrollments/{enrollmentId}/study-sessions',
        {
          params: { path: { enrollmentId: joined.data.classEnrollmentId } },
          body: {
            clientId: randomUUID(),
            idempotencyKey: 'usage-study',
          },
        },
      );
      assert.ok(study.data, JSON.stringify(study.error));
      const { studyId } = study.data;
      const activityId = activities[0]?.activityId ?? '';
      const event = await client.POST(
        '/api/v1/study-sessions/{studyId}/activities',
        {
          params: { path: { studyId } },
          body: {
            activityId,
            eventKey: 'usage-completed',
            kind: 'completed',
            occurredAt: new Date().toISOString(),
            payload: {},
          },
        },
      );
      assert.ok(event.data, JSON.stringify(event.error));
      const completed = await client.POST(
        '/api/v1/study-sessions/{studyId}/activities/{activityId}/completion',
        {
          params: { path: { studyId, activityId } },
          body: { idempotencyKey: 'usage-complete' },
        },
      );
      assert.ok(completed.data, JSON.stringify(completed.error));
      assert.ok((await listed())[0]?.completedAt);

      // The published course is corrected with the plan's next revision. Its
      // files come along, except the one that is to be loaded again.
      credentials.replace(staff);
      const corrected = {
        ...plan,
        revision: 2,
        title: 'Air quality basics, corrected',
        lessons: plan.lessons.map((lesson, index) =>
          index ? lesson : { ...lesson, objectives: ['Read the index'] },
        ),
      };
      assert.match(
        (await check({ ...corrected, revision: 1 })).problems[0]?.message ?? '',
        /must be revision 2/,
      );
      const checked = await check(corrected);
      assert.deepEqual(
        [checked.valid, checked.disposition, checked.changes?.lessons],
        [
          true,
          'revise',
          { added: [], changed: ['m1-l1-read-the-aqi'], removed: [] },
        ],
      );
      const skipped = await importPlan(
        await uploadJson({ ...corrected, revision: 3 }),
      );
      assert.equal(skipped.response.status, 409);
      const revisionFile = await uploadJson(corrected);
      const revised = await importPlan(revisionFile, ['m1-l1-reading']);
      assert.ok(revised.data, JSON.stringify(revised.error));
      const same = await check(corrected);
      assert.deepEqual(
        [same.valid, same.disposition, same.importId],
        [true, 'replay', revised.data.importId],
      );
      const revision = await client.GET(
        '/api/v1/curriculum/plan-imports/{importId}',
        {
          headers,
          params: {
            path: { importId: revised.data.importId },
            query: { operationId },
          },
        },
      );
      assert.deepEqual(
        revision.data?.content.map((item) => [item.assetKey, item.state]),
        [
          ['m1-l1-reading', 'planned'],
          ['m1-l1-video', 'planned'],
          ['m1-l1-worksheet', 'loaded'],
          ['m1-l2-plan-template', 'loaded'],
        ],
      );
      assert.equal(
        revision.data.courses[0]?.courseId,
        draft.courses[0]?.courseId,
      );
      // A draft reaches no class.
      const early = await adopt(
        laterClassId,
        revision.data.courses[0]?.courseVersionId ?? '',
      );
      assert.equal(early.response.status, 422);
      // Taking the revision back leaves the published version alone.
      assert.ok((await discard(revised.data.importId)).data);
      assert.equal((await view()).courses[0]?.state, 'published');
      const settled = await importPlan(revisionFile);
      assert.ok(settled.data, JSON.stringify(settled.error));
      const newer = await publish(settled.data.importId);

      // A class with recorded work keeps its version; one that has not
      // started may move.
      const kept = await adopt(classId, newer.courseVersionId);
      assert.equal(kept.response.status, 422);
      assert.match(kept.error?.message ?? '', /already started/);
      const moved = await adopt(laterClassId, newer.courseVersionId);
      assert.ok(moved.data, JSON.stringify(moved.error));
      assert.equal(
        (await adopt(laterClassId, newer.courseVersionId)).data
          ?.courseVersionId,
        newer.courseVersionId,
      );
      const used = async (id: string) =>
        (
          await client.GET('/api/v1/classes/{classId}/curriculum', {
            headers,
            params: { path: { classId: id } },
          })
        ).data?.courseVersionId;
      assert.equal(await used(classId), courseVersionId);
      assert.equal(await used(laterClassId), newer.courseVersionId);
      credentials.replace(learner.credential ?? '');
      assert.ok((await listed())[0]?.completedAt);
    } finally {
      globalThis.fetch = realFetch;
      await api?.close();
    }
  },
);
