import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import {
  accountMailbox,
  appointTeacher,
  approveLaunch,
  createAccount,
  foundSite,
  giveOrganizationRole,
  offerProgram,
  openClass,
  platformOperator,
  uploadDocument,
} from './support/builders.js';
import {
  curriculumAuthor,
  curriculumStore,
  exampleFiles,
  examplePlan,
} from './support/curriculum-package.js';
import {
  disposableRun,
  startDisposableApi,
  type DisposableApi,
} from './support/disposable-api.js';

/** The data of an accepted request, or its refusal as the failure. */
function accepted<T>(result: { data?: T | undefined; error?: unknown }): T {
  assert.ok(result.data, JSON.stringify(result.error));
  return result.data;
}

void test(
  'Documents are found in Documents and on the person and class they belong to; class staff open each other’s files, an uploaded document opens for its owner and its launch, and nobody else learns of them',
  disposableRun,
  async (context) => {
    const store = curriculumStore();
    const mailbox = accountMailbox();
    let api: DisposableApi | undefined;
    try {
      api = await startDisposableApi({
        database: 'becomuna_test_record_documents',
        poolMax: 2,
        app: { ...store.options, ...mailbox.options },
      });
      store.start();
      const { client, credentials } = api;
      const as = (person: { credential: string }) =>
        credentials.replace(person.credential);

      const founder = await foundSite(api, mailbox, {
        email: 'founder@example.test',
        siteName: 'Harbor Site',
      });
      const stranger = await foundSite(api, mailbox, {
        email: 'stranger@example.test',
        siteName: 'Other Site',
      });
      await approveLaunch(api, founder, await platformOperator(api));
      await giveOrganizationRole(api, {
        organizationId: founder.organizationId,
        roleCode: 'registrar',
        administrator: founder,
        person: founder,
      });
      const account = async (email: string, givenName: string) => {
        const { personId, credential } = await createAccount(api!, mailbox, {
          email,
          purpose: 'personal',
          givenName,
          familyName: 'Hopper',
        });
        return { personId, credential: credential ?? '' };
      };
      const teacher = await account('teacher@example.test', 'Grace');
      const colleague = await account('colleague@example.test', 'Mary');
      const learner = await account('learner@example.test', 'Ada');
      const classmate = await account('classmate@example.test', 'Joan');

      const { organizationId, operationId, siteId } = founder;
      const headers = { 'X-Becomuna-Organization': organizationId };

      // A class that follows a published course with files.
      const plan = examplePlan();
      as(founder);
      const author = curriculumAuthor(api, store, founder);
      const { importId } = accepted(
        await author.importPlan(await author.uploadJson(plan)),
      );
      const courseVersionId = (await author.view(importId)).courses[0]!
        .courseVersionId;
      await author.loadFiles(importId, 'files', exampleFiles());
      await author.release(importId);
      accepted(await author.publish(courseVersionId));
      const { deploymentId } = await offerProgram(api, {
        operationId,
        title: plan.title,
        key: 'record-documents',
      });
      const { classId } = await openClass(api, {
        deploymentId,
        title: plan.title,
        key: 'record-documents',
      });
      accepted(
        await client.POST('/api/v1/classes/{classId}/curriculum-adoptions', {
          headers,
          params: { path: { classId } },
          body: { courseVersionId, idempotencyKey: 'record-documents-adopt' },
        }),
      );
      for (const person of [teacher, colleague])
        await appointTeacher(api, {
          organizationId,
          operationId,
          classId,
          administrator: founder,
          teacher: person,
        });
      for (const person of [learner, classmate]) {
        as(person);
        accepted(
          await client.POST('/api/v1/class-enrollments', {
            body: {
              classId,
              personId: person.personId,
              creditMode: 'noncredit',
              idempotencyKey: `record-documents-${person.personId}`,
            },
          }),
        );
      }

      const upload = async (
        purpose: { assignmentRevisionId: string } | { recipientId: string },
        fileName: string,
        staff = true,
      ) => {
        const bytes = Buffer.from(`%PDF-1.4 ${fileName}`);
        const options = staff ? { headers } : {};
        const begun = accepted(
          await client.POST('/api/v1/files/uploads/batch', {
            ...options,
            body: {
              operationId,
              files: [
                {
                  contentType: 'application/pdf',
                  size: bytes.length,
                  sha256: store.hold(bytes, 'application/pdf'),
                  idempotencyKey: `record-documents-${randomUUID()}`,
                  fileName,
                  ...purpose,
                },
              ],
            },
          }),
        );
        const uploadId = begun.items[0]!.uploadId;
        const target = {
          ...options,
          params: { path: { operationId, uploadId } },
        };
        accepted(
          await client.POST(
            '/api/v1/operations/{operationId}/files/uploads/{uploadId}/complete',
            target,
          ),
        );
        accepted(
          await client.POST(
            '/api/v1/operations/{operationId}/files/uploads/{uploadId}/activate',
            target,
          ),
        );
        return uploadId;
      };
      const documents = async (
        person: { credential: string },
        query: Record<string, string> = {},
        staff = true,
      ) => {
        as(person);
        return accepted(
          await client.GET('/api/v1/me/documents', {
            ...(staff ? { headers } : {}),
            params: { query },
          }),
        ).items;
      };
      const named = (items: Awaited<ReturnType<typeof documents>>) =>
        items.map((item) => `${item.source}: ${item.fileName ?? item.title}`);

      let assignmentId = '';
      let revisionId = '';
      let assetId = '';
      await context.test(
        'a colleague opens the file another teacher put on a draft',
        async () => {
          as(teacher);
          ({ assignmentId, revisionId } = accepted(
            await client.POST('/api/v1/classes/{classId}/assignments', {
              headers,
              params: { path: { classId } },
              body: {
                title: 'Read the map',
                instructions: 'Use the attached map.',
                idempotencyKey: 'record-documents-assignment',
              },
            }),
          ));
          assetId = await upload(
            { assignmentRevisionId: revisionId },
            'smoke map.pdf',
          );
          accepted(
            await client.PUT(
              '/api/v1/classes/{classId}/assignments/{assignmentId}/files',
              {
                headers,
                params: { path: { classId, assignmentId } },
                body: {
                  revisionId,
                  expectedAssetIds: [],
                  uploadIds: [assetId],
                },
              },
            ),
          );
          const open = (person: { credential: string }, staff = true) => {
            as(person);
            return client.POST(
              '/api/v1/classes/{classId}/staff-assignments/{assignmentId}/files/{assetId}/download',
              {
                ...(staff ? { headers } : {}),
                params: { path: { classId, assignmentId, assetId } },
              },
            );
          };
          const opened = await open(colleague);
          assert.match(
            store.open(accepted(opened).url)?.toString() ?? '',
            /smoke map/,
          );
          assert.match(
            opened.response.headers.get('cache-control') ?? '',
            /no-store/,
          );
          for (const [person, staff] of [
            [learner, false],
            [stranger, false],
          ] as const)
            assert.equal((await open(person, staff)).response.status, 404);

          as(colleague);
          const listed = accepted(
            await client.GET('/api/v1/classes/{classId}/staff-assignments', {
              headers,
              params: { path: { classId } },
            }),
          ).items.find((item) => item.assignmentId === assignmentId);
          assert.deepEqual(
            listed?.files.map((file) => [file.fileName, file.own]),
            [['smoke map.pdf', false]],
          );
          assert.ok(
            named(await documents(colleague, { classId })).includes(
              'assignment-attachment: smoke map.pdf',
            ),
          );
          // A draft's file is not the learner's yet.
          assert.ok(
            !named(await documents(learner, { classId }, false)).some((name) =>
              name.includes('smoke map'),
            ),
          );
        },
      );

      await context.test(
        'handed-in work is on the learner’s record for class staff only',
        async () => {
          as(teacher);
          accepted(
            await client.POST('/api/v1/assignments/{assignmentId}/publish', {
              headers,
              params: { path: { assignmentId } },
              body: {
                revisionId,
                maxPoints: '10',
                idempotencyKey: 'record-documents-publish',
              },
            }),
          );
          as(learner);
          const given = accepted(
            await client.GET(
              '/api/v1/classes/{classId}/assignments/{assignmentId}/files',
              { params: { path: { classId, assignmentId } } },
            ),
          );
          assert.deepEqual(
            given.items.map((file) => file.fileName),
            ['smoke map.pdf'],
          );
          const recipientId = accepted(
            await client.GET('/api/v1/classes/{classId}/assignments', {
              params: { path: { classId } },
            }),
          ).items.find((item) => item.assignmentId === assignmentId)!.id;
          const handedIn = await upload({ recipientId }, 'my route.pdf', false);
          accepted(
            await client.POST(
              '/api/v1/assignments/{assignmentId}/submissions',
              {
                params: { path: { assignmentId } },
                body: {
                  response: { text: 'My route is attached.' },
                  uploadIds: [handedIn],
                  idempotencyKey: 'record-documents-hand-in',
                },
              },
            ),
          );
          const mine = accepted(
            await client.GET('/api/v1/assignments/{assignmentId}/my-work', {
              params: { path: { assignmentId } },
            }),
          );
          assert.equal(mine.items[0]?.files[0]?.fileName, 'my route.pdf');

          const { personId } = learner;
          assert.deepEqual(named(await documents(teacher, { personId })), [
            'student-work: my route.pdf',
          ]);
          assert.deepEqual(
            named(await documents(teacher, { personId: classmate.personId })),
            [],
          );
          // Not the office, another school or a classmate.
          assert.deepEqual(await documents(founder, { personId }), []);
          assert.deepEqual(await documents(stranger, { personId }, false), []);
          assert.deepEqual(await documents(classmate, { personId }, false), []);
          credentials.replace('');
          assert.equal(
            (
              await client.GET('/api/v1/me/documents', {
                params: { query: { personId } },
              })
            ).response.status,
            401,
          );
        },
      );

      await context.test(
        'class staff and learners find and open the same curriculum files',
        async () => {
          const forStaff = (await documents(teacher, { classId })).filter(
            (item) => item.source === 'class-curriculum',
          );
          const forLearner = (
            await documents(learner, { classId }, false)
          ).filter((item) => item.source === 'class-material');
          const ids = (items: typeof forStaff) =>
            items.map((item) => item.documentId).sort();
          assert.ok(forStaff.length > 0);
          assert.deepEqual(ids(forStaff), ids(forLearner));

          const file = forStaff[0]!;
          const open = (person: { credential: string }, staff = true) => {
            as(person);
            return client.POST(
              '/api/v1/classes/{classId}/staff-curriculum/activities/{activityId}/files/{assetId}/download',
              {
                ...(staff ? { headers } : {}),
                params: {
                  path: {
                    classId,
                    activityId: file.recordId,
                    assetId: file.documentId,
                  },
                },
              },
            );
          };
          assert.ok(store.open(accepted(await open(teacher)).url));
          for (const person of [learner, stranger])
            assert.equal((await open(person, false)).response.status, 404);
        },
      );

      await context.test(
        'the files of an imported course plan are found by those who write the catalog',
        async () => {
          const planned = (person: { credential: string }, staff = true) =>
            documents(person, { group: 'organization' }, staff).then((items) =>
              items.filter((item) => item.source === 'course-plan-file'),
            );
          const found = await planned(founder);
          assert.deepEqual(
            found.map((item) => item.assetKey).sort(),
            exampleFiles()
              .map((file) => file.assetKey)
              .sort(),
          );
          const file = found[0]!;
          assert.equal(file.context, plan.title);
          assert.equal(file.recordId, importId);
          const open = (person: { credential: string }, staff = true) => {
            as(person);
            return client.POST(
              '/api/v1/curriculum/plan-imports/{importId}/content/{assetKey}/download',
              {
                ...(staff ? { headers } : {}),
                params: {
                  path: { importId, assetKey: file.assetKey ?? '' },
                },
                body: { operationId: file.operationId ?? '' },
              },
            );
          };
          assert.ok(store.open(accepted(await open(founder)).url));
          assert.deepEqual(await planned(teacher), []);
          assert.deepEqual(await planned(stranger, false), []);
          assert.equal((await open(teacher)).response.status, 404);
        },
      );

      await context.test(
        'an uploaded document is found, opened and versioned by its owner',
        async () => {
          as(founder);
          const lease = await uploadDocument(api!, store, {
            organizationId,
            operationId,
            title: 'Building lease',
            bytes: Buffer.from('%PDF-1.4 lease'),
            key: 'record-documents-lease',
          });
          const mine = (
            await documents(founder, { group: 'organization' })
          ).filter((item) => item.source === 'uploaded-document');
          assert.deepEqual(
            mine.map((item) => [item.title, item.documentId, item.versions]),
            [['Building lease', lease.versionId, 1]],
          );
          const read = (person: { credential: string }, staff = true) => {
            as(person);
            return client.GET('/api/v1/files/document-versions/{versionId}', {
              ...(staff ? { headers } : {}),
              params: { path: { versionId: lease.versionId } },
            });
          };
          const open = (person: { credential: string }, staff = true) => {
            as(person);
            return client.POST(
              '/api/v1/files/document-versions/{versionId}/download',
              {
                ...(staff ? { headers } : {}),
                params: { path: { versionId: lease.versionId } },
              },
            );
          };
          const versions = accepted(await read(founder));
          assert.deepEqual(
            [
              versions.title,
              versions.canAddVersion,
              versions.complete,
              versions.items.map((item) => item.revision),
            ],
            ['Building lease', true, true, [1]],
          );
          assert.match(
            store.open(accepted(await open(founder)).url)?.toString() ?? '',
            /lease/,
          );
          for (const [person, staff] of [
            [teacher, true],
            [learner, false],
            [stranger, false],
          ] as const) {
            assert.equal((await read(person, staff)).response.status, 404);
            assert.equal((await open(person, staff)).response.status, 404);
          }

          // As the source of a launch it belongs to that launch.
          as(founder);
          const site = { organizationId, operationId, siteId };
          const launch = accepted(
            await client.POST(
              '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/launches',
              {
                headers,
                params: { path: site },
                body: { idempotencyKey: 'record-documents-launch' },
              },
            ),
          );
          accepted(
            await client.POST(
              '/api/v1/organizations/{organizationId}/operations/{operationId}/sites/{siteId}/launches/{launchId}/inputs',
              {
                headers,
                params: { path: { ...site, launchId: launch.id } },
                body: {
                  kind: 'document',
                  label: 'The lease',
                  documentVersionId: lease.versionId,
                  rightsBasis: 'owned',
                  idempotencyKey: 'record-documents-source',
                },
              },
            ),
          );
          const [placed] = await documents(founder, { query: 'lease' });
          assert.deepEqual(
            [placed?.recordId, placed?.siteId],
            [launch.id, siteId],
          );
        },
      );
    } finally {
      store.stop();
      await api?.close();
    }
  },
);
