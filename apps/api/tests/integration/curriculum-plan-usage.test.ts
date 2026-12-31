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
  lessons: { teacherGuide: string }[];
  assets: { key: string; kind: string }[];
}
interface ContentMap {
  content: { assetKey: string; file: string | null }[];
}

void test(
  'The example curriculum package goes from upload to a published course, into a class, and a learner reads its instructions, opens its files and completes an activity',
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
      const importPlan = (file: { uploadId: string; rightsGrantId: string }) =>
        client.POST('/api/v1/curriculum/plan-imports', {
          headers,
          body: {
            operationId,
            uploadId: file.uploadId,
            rightsGrantId: file.rightsGrantId,
          },
        });

      const planBytes = packageFile('plan.json');
      const plan = JSON.parse(planBytes.toString()) as Plan;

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
      const second = written?.[1];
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

      const release = (await view()).courses[0]?.release;
      assert.equal(release?.ready, true, JSON.stringify(release));
      const approved = await client.POST(
        '/api/v1/curriculum/plan-imports/{importId}/courses/{courseVersionId}/reviews',
        {
          headers,
          params: { path: { importId, courseVersionId } },
          body: {
            operationId,
            decision: 'approved',
            contentDigest: release?.contentDigest ?? '',
            idempotencyKey: 'usage-review',
          },
        },
      );
      assert.ok(approved.data, JSON.stringify(approved.error));
      const published = await client.POST('/api/v1/curriculum/publications', {
        headers,
        body: {
          operationId,
          courseVersionId,
          idempotencyKey: 'usage-publish',
        },
      });
      assert.ok(published.data, JSON.stringify(published.error));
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
      const adopted = await client.POST(
        '/api/v1/classes/{classId}/curriculum-adoptions',
        {
          headers,
          params: { path: { classId } },
          body: { courseVersionId, idempotencyKey: 'usage-adopt' },
        },
      );
      assert.ok(adopted.data, JSON.stringify(adopted.error));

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
    } finally {
      globalThis.fetch = realFetch;
      await api?.close();
    }
  },
);
