import assert from 'node:assert/strict';
import test from 'node:test';
import {
  acceptListing,
  accountMailbox,
  agreeRevenueShare,
  appointTeacher,
  approveLaunch,
  contextHeaders,
  createAccount,
  createTeenager,
  enrollTeenager,
  foundSite,
  giveOrganizationRole,
  joinClass,
  offerProgram,
  openClass,
  platformOperator,
  proposeListing,
} from './support/builders.js';
import {
  coursesUnlikeTheirPlan,
  curriculumAuthor,
  curriculumStore,
  exampleFiles,
  examplePlan,
  type PlannedFile,
} from './support/curriculum-package.js';
import {
  disposableRun,
  startDisposableApi,
  type DisposableApi,
} from './support/disposable-api.js';
import {
  WEBHOOK_PATH,
  openPaymentWorker,
  signedPaymentEvent,
  stripeDouble,
} from './support/stripe.js';

/** The data of an accepted request, or its refusal as the failure. */
function accepted<T>(result: { data?: T | undefined; error?: unknown }): T {
  assert.ok(result.data, JSON.stringify(result.error));
  return result.data;
}

const FACILITATOR_GUIDE = 'Open the room at six and start the video call.';
const answers: PlannedFile = {
  assetKey: 'answer-notes',
  bytes: Buffer.from('An index of 120 is orange.'),
  contentType: 'text/plain',
};
const slides: PlannedFile = {
  assetKey: 'leader-slides',
  bytes: Buffer.from('Slides with speaker notes.'),
  contentType: 'application/pdf',
};

/** The example, with a file for staff in each lesson and a room guide. */
function staffedPlan() {
  const plan = examplePlan();
  const [course] = plan.courses;
  return {
    ...plan,
    lessons: plan.lessons.map((lesson, index) =>
      index
        ? { ...lesson, staffAssetKeys: [slides.assetKey] }
        : {
            ...lesson,
            staffAssetKeys: [answers.assetKey],
            facilitatorGuide: FACILITATOR_GUIDE,
          },
    ),
    assets: [
      ...plan.assets,
      {
        key: answers.assetKey,
        title: 'Answer notes',
        kind: 'guide' as const,
      },
      {
        key: slides.assetKey,
        title: 'Leader slides',
        kind: 'presentation' as const,
      },
    ],
    courses: [
      {
        ...course!,
        deliveryPlans: course!.deliveryPlans.map((delivery) => ({
          ...delivery,
          requiredAssetKeys: [...delivery.requiredAssetKeys, answers.assetKey],
        })),
      },
    ],
  };
}

void test(
  "Staff files and the facilitator's guide reach a course's authors and the staff of its classes, a buyer's too, and no learner, guardian, teacher of another class or stranger by any route",
  disposableRun,
  async (context) => {
    const store = curriculumStore();
    const mailbox = accountMailbox();
    const stripe = stripeDouble();
    let api: DisposableApi | undefined;
    try {
      api = await startDisposableApi({
        database: 'becomuna_test_course_staff_files',
        poolMax: 2,
        app: (disposable) => {
          const worker = openPaymentWorker(disposable, stripe);
          return {
            ...store.options,
            ...mailbox.options,
            paymentProvider: worker.provider,
            paymentWebhookTarget: worker.webhookTarget,
          };
        },
      });
      store.start();
      const { app, client, credentials, database } = api;
      const as = (person: { credential: string }) =>
        credentials.replace(person.credential);
      const site = (name: string) =>
        foundSite(api!, mailbox, {
          email: `${name.toLowerCase()}@example.test`,
          siteName: `${name} Site`,
        });
      const founder = await site('Harbor');
      const seller = await site('Seller');
      const buyer = await site('Buyer');
      const operator = await platformOperator(api);
      await approveLaunch(api, founder, operator);
      await approveLaunch(api, buyer, operator);
      for (const person of [founder, seller, buyer]) {
        await giveOrganizationRole(api, {
          organizationId: person.organizationId,
          roleCode: 'registrar',
          administrator: person,
          person,
        });
      }
      const account = async (name: string) => {
        const { personId, credential } = await createAccount(api!, mailbox, {
          email: `${name.toLowerCase()}@example.test`,
          purpose: 'personal',
          givenName: name,
          familyName: 'Hopper',
        });
        return { personId, credential: credential ?? '' };
      };
      const teacher = await account('Teacher');
      const otherTeacher = await account('Another');
      const buyersTeacher = await account('Remote');
      const learner = await account('Learner');
      const family = await createTeenager(api, mailbox, {
        familyName: 'Lovelace',
        teenager: { email: 'teen@example.test', givenName: 'Ada' },
        parent: { email: 'parent@example.test', givenName: 'Anne' },
      });
      const { organizationId, operationId } = founder;
      const headers = contextHeaders(organizationId);

      as(founder);
      const author = curriculumAuthor(api, store, founder);
      const plan = staffedPlan();
      const { importId } = accepted(
        await author.importPlan(await author.uploadJson(plan)),
      );
      assert.equal(coursesUnlikeTheirPlan(database), '');
      const { courseVersionId } = (await author.view(importId)).courses[0]!;
      const lessons = (version = courseVersionId) =>
        client.GET('/api/v1/curriculum/versions/{courseVersionId}/lessons', {
          params: { path: { courseVersionId: version } },
        });
      const openStaffFile = (lessonId: string, assetId: string) =>
        client.POST(
          '/api/v1/curriculum/lessons/{lessonId}/staff-files/{assetId}/download',
          { params: { path: { lessonId, assetId } } },
        );

      await context.test('a course waits for a required file', async () => {
        await author.loadFiles(importId, 'learner-files', exampleFiles());
        const waiting = await author.view(importId);
        assert.deepEqual(
          waiting.courses[0]?.release.blockers.map((item) => [
            item.title,
            item.reason,
          ]),
          [['Answer notes', 'not_loaded']],
        );
        assert.deepEqual(
          waiting.content.flatMap((item) =>
            item.staffOnly ? [[item.assetKey, item.loadable]] : [],
          ),
          [
            [answers.assetKey, true],
            [slides.assetKey, true],
          ],
        );
      });

      const before = (await author.view(importId)).courses[0]!.release;
      const loaded = await author.loadFiles(importId, 'staff-files', [
        answers,
        slides,
      ]);
      const [answersId, slidesId] = loaded.map((item) => item.file.uploadId);
      assert.ok(answersId && slidesId);
      const [first, second] = accepted(await lessons()).items;
      assert.ok(first && second);

      await context.test('authors see, open and edit them', async () => {
        assert.deepEqual(first.staffFiles, [
          {
            assetId: answersId,
            title: 'Answer notes',
            kind: 'guide',
            contentType: 'text/plain',
          },
        ]);
        assert.deepEqual(
          second.staffFiles.map((file) => file.assetId),
          [slidesId],
        );
        assert.equal(first.facilitatorGuide, FACILITATOR_GUIDE);
        assert.equal(second.facilitatorGuide, null);
        const { url } = accepted(
          await openStaffFile(first.lessonId, answersId),
        );
        assert.deepEqual(store.open(url), answers.bytes);
        // A file opens only from its own lesson.
        assert.equal(
          (await openStaffFile(second.lessonId, answersId)).response.status,
          404,
        );
        const save = async (
          expectedRevision: string | null,
          facilitatorGuide?: string | null,
        ) => {
          const saved = await client.PUT(
            '/api/v1/curriculum/lessons/{lessonId}/content',
            {
              headers,
              params: { path: { lessonId: second.lessonId } },
              body: {
                teacherGuide: second.teacherGuide,
                expectedRevision,
                activities: [],
                ...(facilitatorGuide === undefined ? {} : { facilitatorGuide }),
              },
            },
          );
          const now = accepted(await lessons()).items[1]!;
          return [saved.response.status, now.facilitatorGuide, now.revision];
        };
        const [status, guide, revision] = await save(
          second.revision,
          'Bring the printed plans.',
        );
        assert.deepEqual([status, guide], [200, 'Bring the printed plans.']);
        // The guide is part of what an author must have read to save.
        assert.equal((await save(second.revision, null))[0], 409);
        // An older screen that does not send it leaves it alone.
        const kept = await save(revision as string);
        assert.deepEqual(kept.slice(0, 2), [200, 'Bring the printed plans.']);
        const cleared = await save(kept[2] as string, null);
        assert.deepEqual(cleared.slice(0, 2), [200, null]);
      });

      await context.test('a staff file is used nowhere else', async () => {
        const draft = await client.POST('/api/v1/curriculum/drafts', {
          headers,
          body: {
            operationId,
            title: 'Leaks the answers',
            code: 'LEAK',
            revision: 1,
            units: [
              {
                title: 'Unit',
                lessons: [
                  {
                    title: 'Lesson',
                    activities: [
                      { title: 'Read', kind: 'reading', assetId: answersId },
                    ],
                  },
                ],
              },
            ],
            idempotencyKey: 'leaks-the-answers',
          },
        });
        assert.equal(draft.response.status, 422, JSON.stringify(draft.data));
        const material = await client.POST(
          '/api/v1/organizations/{organizationId}/materials',
          {
            headers,
            params: { path: { organizationId } },
            body: {
              operationId,
              assetId: answersId,
              title: 'Answers',
              description: 'Answers for sale.',
              fileName: 'answers.txt',
              amount: '0',
              currency: 'USD',
              idempotencyKey: 'answers-for-sale',
            },
          },
        );
        assert.equal(
          material.response.status,
          422,
          JSON.stringify(material.data),
        );
      });

      const ready = await author.release(importId);
      // A reviewer approves the staff files too.
      assert.notEqual(before.contentDigest, ready.release.contentDigest);
      const { deploymentId } = await offerProgram(api, {
        operationId,
        title: plan.title,
        key: 'staff-files',
      });
      const open = async (key: string) =>
        (await openClass(api!, { deploymentId, title: key, key })).classId;
      const classId = await open('staff-files');
      const otherClassId = await open('another-class');
      const adopt = (inClass: string, inHeaders = headers) =>
        client.POST('/api/v1/classes/{classId}/curriculum-adoptions', {
          headers: inHeaders,
          params: { path: { classId: inClass } },
          body: { courseVersionId, idempotencyKey: `adopt-${inClass}` },
        });
      accepted(await adopt(classId));
      const appoint = (
        inClass: string,
        person: typeof teacher,
        at: typeof founder = founder,
      ) =>
        appointTeacher(api!, {
          organizationId: at.organizationId,
          operationId: at.operationId,
          classId: inClass,
          administrator: at,
          teacher: person,
        });
      await appoint(classId, teacher);
      await appoint(otherClassId, otherTeacher);
      as(learner);
      await joinClass(api, {
        classId,
        personId: learner.personId,
        key: 'staff-files',
      });
      await enrollTeenager(api, {
        family,
        administrator: founder,
        organizationId,
        deploymentId,
        classId,
        key: 'staff-files-teen',
        scope: { enrollment: true, purchase: true },
      });

      /** What the staff of a class get, and the bytes they open. */
      const reads = async (person: { credential: string }) => {
        as(person);
        const read = accepted(await lessons());
        assert.equal(read.items[0]?.facilitatorGuide, FACILITATOR_GUIDE);
        assert.equal(read.items[0].staffFiles[0]?.assetId, answersId);
        const { url } = accepted(
          await openStaffFile(first.lessonId, answersId),
        );
        assert.deepEqual(store.open(url), answers.bytes);
      };
      await context.test('the class teacher reads and opens them', () =>
        reads(teacher),
      );

      const activities = accepted(await lessons()).items.flatMap((lesson) =>
        lesson.activities.map((activity) => activity.activityId),
      );
      /** Every route that reads this class's course or hands out a file. */
      const reachesNothing = async (person: { credential: string }) => {
        as(person);
        const params = { params: { path: { classId } } };
        const answersGiven = await Promise.all([
          lessons(),
          client.GET('/api/v1/classes/{classId}/curriculum', params),
          client.GET('/api/v1/classes/{classId}/curriculum/activities', params),
          client.GET('/api/v1/classes/{classId}/planned-work', params),
          client.GET('/api/v1/me/documents', {}),
          author.read(importId),
        ]);
        const text = JSON.stringify(answersGiven.map((item) => item.data));
        for (const secret of [
          answersId,
          slidesId,
          'Answer notes',
          'Leader slides',
          FACILITATOR_GUIDE,
        ]) {
          assert.ok(!text.includes(secret), secret);
        }
        assert.equal(answersGiven[0].response.status, 404);
        for (const [lesson, assetId] of [
          [first.lessonId, answersId],
          [second.lessonId, slidesId],
        ] as const) {
          const tries = await Promise.all([
            openStaffFile(lesson, assetId),
            author.openFile(importId, answers.assetKey),
            client.POST(
              '/api/v1/operations/{operationId}/files/uploads/{uploadId}/download',
              { params: { path: { operationId, uploadId: assetId } } },
            ),
            ...activities.map((activityId) =>
              client.POST(
                '/api/v1/classes/{classId}/curriculum/activities/{activityId}/files/{assetId}/download',
                { params: { path: { classId, activityId, assetId } } },
              ),
            ),
          ]);
          for (const tried of tries) {
            assert.equal(tried.data, undefined);
            assert.ok(
              [403, 404].includes(tried.response.status),
              JSON.stringify(tried.error),
            );
          }
        }
      };
      for (const [who, person] of [
        ['a learner', learner],
        ['a teenager in the class', family.teenager],
        ['their parent', family.parent],
        ['a teacher of another class', otherTeacher],
        ['another organization', buyer],
        ["another organization's teacher", buyersTeacher],
      ] as const) {
        await context.test(`${who} reaches nothing`, () =>
          reachesNothing(person),
        );
      }
      await context.test('the learner still opens learner files', async () => {
        as(learner);
        const { items } = accepted(
          await client.GET('/api/v1/classes/{classId}/curriculum/activities', {
            params: { path: { classId } },
          }),
        );
        const reading = items.find((item) => item.assetIds.length)!;
        accepted(
          await client.POST(
            '/api/v1/classes/{classId}/curriculum/activities/{activityId}/files/{assetId}/download',
            {
              params: {
                path: {
                  classId,
                  activityId: reading.activityId,
                  assetId: reading.assetIds[0]!,
                },
              },
            },
          ),
        );
      });

      await context.test('a license covers them for its class', async () => {
        as(founder);
        const files = (await author.view(importId)).content.length;
        const owned = database
          .read(
            `SELECT string_agg(i.asset_id::text,',') FROM content_manifest_items i
               JOIN content_manifests m ON m.id=i.manifest_id
              WHERE m.course_version_id='${courseVersionId}'`,
          )
          .split(',');
        assert.ok(owned.includes(answersId) && owned.length < files);
        const allow = async (assetId: string) =>
          accepted(
            await client.POST(
              '/api/v1/organizations/{organizationId}/curriculum-distribution-rights',
              {
                headers,
                params: { path: { organizationId } },
                body: {
                  distributorId: seller.organizationId,
                  assetId,
                  validTo: null,
                  idempotencyKey: `allow-${assetId}`,
                },
              },
            ),
          );
        for (const assetId of owned) await allow(assetId);
        const revenueShareAgreementId = await agreeRevenueShare(api!, {
          supplier: founder,
          distributor: seller,
          supplierShareBps: 7000,
          key: 'air-quality',
        });
        const listing = await proposeListing(api!, {
          supplier: founder,
          distributor: seller,
          title: 'Air quality',
          key: 'air-quality',
          courseVersionId,
          paid: { amount: '100.00', revenueShareAgreementId },
        });
        as(seller);
        await acceptListing(api!, seller.organizationId, listing.agreementId);
        as(buyer);
        const { orderId, lineId } = accepted(
          await client.POST(
            '/api/v1/organizations/{organizationId}/curriculum-purchases',
            {
              headers: contextHeaders(buyer.organizationId),
              params: { path: { organizationId: buyer.organizationId } },
              body: { ...listing, idempotencyKey: 'order-air-quality' },
            },
          ),
        );
        as(seller);
        const order = {
          headers: contextHeaders(seller.organizationId),
          params: { path: { organizationId: seller.organizationId, orderId } },
        };
        accepted(
          await client.POST('/api/v1/purchases/{orderId}/invoice', {
            headers: order.headers,
            params: { path: { orderId } },
          }),
        );
        as(buyer);
        accepted(
          await client.POST(
            '/api/v1/organizations/{organizationId}/curriculum-purchases/{orderId}/checkout',
            {
              headers: contextHeaders(buyer.organizationId),
              params: {
                path: { organizationId: buyer.organizationId, orderId },
              },
            },
          ),
        );
        const reference = 'pi_air_quality';
        stripe.intents.set(reference, {
          orderId,
          amount: 10_000,
          status: 'succeeded',
        });
        const event = signedPaymentEvent('evt_air_quality', reference, orderId);
        const delivered = await app.inject({
          method: 'POST',
          url: WEBHOOK_PATH,
          headers: event.headers,
          payload: event.payload,
        });
        assert.equal(delivered.statusCode, 204);
        as(seller);
        accepted(
          await client.POST(
            '/api/v1/organizations/{organizationId}/curriculum-purchases/{orderId}/fulfillment',
            { ...order, body: { lineId, idempotencyKey: 'issue-air-quality' } },
          ),
        );
        as(buyer);
        const theirs = await offerProgram(api!, {
          operationId: buyer.operationId,
          title: 'Air quality here',
          key: 'licensed',
        });
        const licensed = await openClass(api!, {
          deploymentId: theirs.deploymentId,
          title: 'Air quality here',
          key: 'licensed',
        });
        accepted(
          await adopt(licensed.classId, contextHeaders(buyer.organizationId)),
        );
        await appoint(licensed.classId, buyersTeacher, buyer);
        await reads(buyersTeacher);
        await reachesNothing(learner);
      });

      await context.test('the next revision keeps staff files', async () => {
        as(founder);
        const next = { ...plan, revision: 2 };
        const revised = accepted(
          await author.importPlan(await author.uploadJson(next)),
        );
        const states = async (id: string) =>
          Object.fromEntries(
            (await author.view(id)).content.map((item) => [
              item.assetKey,
              item.state,
            ]),
          );
        const carried = await states(revised.importId);
        assert.equal(carried[answers.assetKey], 'loaded');
        assert.equal(carried[slides.assetKey], 'loaded');
        accepted(await author.discard(revised.importId));

        // A file that becomes a learner's is not carried: it is loaded again.
        const [lesson, ...others] = next.lessons;
        const { staffAssetKeys, ...open } = lesson!;
        assert.ok(staffAssetKeys);
        const moved = accepted(
          await author.importPlan(
            await author.uploadJson({
              ...next,
              lessons: [
                {
                  ...open,
                  assetKeys: [...open.assetKeys, answers.assetKey],
                  activities: open.activities!.map((activity, index) =>
                    index
                      ? activity
                      : {
                          ...activity,
                          assetKeys: [...activity.assetKeys, answers.assetKey],
                        },
                  ),
                },
                ...others,
              ],
            }),
          ),
        );
        const shown = await states(moved.importId);
        assert.equal(shown[answers.assetKey], 'planned');
        assert.equal(shown[slides.assetKey], 'loaded');
      });
    } finally {
      store.stop();
      await api?.close();
    }
  },
);
