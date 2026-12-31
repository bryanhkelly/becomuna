import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import {
  accountMailbox,
  appointTeacher,
  approveLaunch,
  contextHeaders,
  createAccount,
  foundSite,
  giveOrganizationRole,
  giveSiteAddress,
  joinClass,
  offerProgram,
  openClass,
  PLATFORM_ORGANIZATION,
  platformOperator,
} from './support/builders.js';
import {
  communityClassPlan,
  curriculumAuthor,
  curriculumStore,
  packageFiles,
} from './support/curriculum-package.js';
import {
  disposableRun,
  startDisposableApi,
  type DisposableApi,
} from './support/disposable-api.js';

const ZONE = 'America/New_York';
const COURSE = 'shcu-ai-everyday';
const ANOTHER = 'shcu-small-business';

function accepted<T>(result: { data?: T | undefined; error?: unknown }): T {
  assert.ok(result.data, JSON.stringify(result.error));
  return result.data;
}

/** A day at the school, some days from today. */
const schoolDay = (offset: number) => {
  const date = new Date(Date.now() + offset * 86_400_000);
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: ZONE,
    dateStyle: 'short',
  }).format(date);
};

void test(
  'The platform organization keeps its own courses and licenses them, free, to a school that plans a class from one: sessions, quizzes, guides and staff files come with the license',
  disposableRun,
  async (context) => {
    const store = curriculumStore();
    const mailbox = accountMailbox();
    let api: DisposableApi | undefined;
    try {
      api = await startDisposableApi({
        database: 'becomuna_test_own_license',
        poolMax: 2,
        app: { ...store.options, ...mailbox.options },
      });
      store.start();
      const { client, credentials } = api;
      const as = (person: { credential: string }) =>
        credentials.replace(person.credential);
      const school = await foundSite(api, mailbox, {
        email: 'school@example.test',
        siteName: 'Hayward Site',
      });
      const stranger = await foundSite(api, mailbox, {
        email: 'stranger@example.test',
        siteName: 'Other Site',
      });
      const owner = await platformOperator(api);
      await approveLaunch(api, school, owner);
      await giveOrganizationRole(api, {
        organizationId: school.organizationId,
        roleCode: 'registrar',
        administrator: school,
        person: school,
      });
      const account = async (name: string) => {
        const { personId, credential } = await createAccount(api!, mailbox, {
          email: `${name.toLowerCase()}@example.test`,
          purpose: 'personal',
          givenName: name,
          familyName: 'Hopper',
        });
        return { personId, credential: credential ?? '' };
      };
      const leader = await account('Grace');
      const learner = await account('Ada');
      const platform = contextHeaders(PLATFORM_ORGANIZATION);
      const organization = {
        params: { path: { organizationId: PLATFORM_ORGANIZATION } },
        headers: platform,
      };

      // A home for the courses, which the platform organization did not have.
      as(owner);
      const operationId = randomUUID();
      const library = { id: operationId, name: 'Becomuna courses' };
      const home = await client.POST(
        '/api/v1/organizations/{organizationId}/operations',
        { ...organization, body: { ...library, kind: 'online_learning' } },
      );
      assert.equal(home.response.status, 201, JSON.stringify(home.error));

      const author = curriculumAuthor(api, store, {
        organizationId: PLATFORM_ORGANIZATION,
        operationId,
      });
      /** Upload, review, publish, price at zero and offer one package. */
      const offer = async (name: typeof COURSE | typeof ANOTHER) => {
        as(owner);
        const { importId } = accepted(
          await author.importPlan(
            await author.upload(communityClassPlan(name), 'application/json'),
          ),
        );
        const files = packageFiles(name);
        for (let from = 0; from < files.length; from += 20)
          await author.loadFiles(
            importId,
            `files-${from}`,
            files.slice(from, from + 20),
          );
        const { courseVersionId } = await author.release(importId);
        const { offeringVersionId } = accepted(
          await client.POST('/api/v1/offerings/publications', {
            headers: platform,
            body: {
              operationId,
              programTitle: `${name} license`,
              offeringTitle: `${name} license`,
              description: 'The course, for organizations that teach it.',
              revision: 1,
              creditEligible: false,
              courseVersionIds: [courseVersionId],
              idempotencyKey: `${name}-offering`,
            },
          }),
        );
        const price = async (amount: string) =>
          accepted(
            await client.POST(
              '/api/v1/organizations/{organizationId}/offering-versions/{offeringVersionId}/prices',
              {
                headers: platform,
                params: {
                  path: {
                    organizationId: PLATFORM_ORGANIZATION,
                    offeringVersionId,
                  },
                },
                body: {
                  amount,
                  currency: 'USD',
                  validFrom: null,
                  idempotencyKey: `${name}-price-${amount}`,
                },
              },
            ),
          ).priceId;
        const list = (priceId: string) =>
          client.POST(
            '/api/v1/organizations/{organizationId}/curriculum-listings',
            {
              ...organization,
              body: {
                distributorId: PLATFORM_ORGANIZATION,
                courseVersionId,
                offeringVersionId,
                priceId,
                mandateValidTo: null,
                licenseValidTo: null,
                revenueShareAgreementId: null,
                idempotencyKey: `${name}-listing-${priceId}`,
              },
            },
          );
        return { courseVersionId, price, list };
      };
      const course = await offer(COURSE);
      await context.test(
        'only a free listing needs no distributor',
        async () => {
          const paid = await course.list(await course.price('25.00'));
          assert.equal(paid.response.status, 422, JSON.stringify(paid.error));
        },
      );
      const priceId = await course.price('0.00');
      const listing = accepted(await course.list(priceId));
      assert.equal(listing.state, 'active');
      // Asked again, it says the same.
      assert.deepEqual(accepted(await course.list(priceId)), listing);

      const at = contextHeaders(school.organizationId);
      const atSchool = contextHeaders(
        school.organizationId,
        school.operationId,
      );
      const inSchool = {
        headers: at,
        params: { path: { organizationId: school.organizationId } },
      };
      const order = (
        listed: { agreementId: string; priceId: string },
        key: string,
      ) =>
        client.POST(
          '/api/v1/organizations/{organizationId}/curriculum-purchases',
          { ...inSchool, body: { ...listed, idempotencyKey: `order-${key}` } },
        );
      const issue = (placed: { orderId: string; lineId: string }) =>
        client.POST(
          '/api/v1/organizations/{organizationId}/curriculum-purchases/{orderId}/fulfillment',
          {
            headers: platform,
            params: {
              path: {
                organizationId: PLATFORM_ORGANIZATION,
                orderId: placed.orderId,
              },
            },
            body: {
              lineId: placed.lineId,
              idempotencyKey: `issue-${placed.orderId}`,
            },
          },
        );
      const held = async () =>
        accepted(
          await client.GET(
            '/api/v1/organizations/{organizationId}/acquired-curriculum',
            inSchool,
          ),
        ).items.map((item) => [item.courseVersionId, item.licenseEffective]);

      as(school);
      const { deploymentId } = await offerProgram(api, {
        operationId: school.operationId,
        title: 'Everyday AI',
        key: 'licensed',
      });
      const { classId } = await openClass(api, {
        deploymentId,
        title: 'Everyday AI',
        key: 'licensed',
        deliveryMode: 'onsite',
        sessionCount: 0,
        startsInDays: 0,
      });
      const inClass = { headers: at, params: { path: { classId } } };
      const adopt = (courseVersionId: string) =>
        client.POST('/api/v1/classes/{classId}/curriculum-adoptions', {
          ...inClass,
          body: { courseVersionId, idempotencyKey: `adopt-${classId}` },
        });

      await context.test(
        'the school orders it, and the owner issues it',
        async () => {
          const found = accepted(
            await client.GET(
              '/api/v1/organizations/{organizationId}/curriculum-marketplace',
              inSchool,
            ),
          );
          assert.deepEqual(
            found.items.map((item) => [
              item.listingId,
              item.supplierId,
              Number(item.unitAmount),
            ]),
            [[listing.agreementId, PLATFORM_ORGANIZATION, 0]],
          );
          // Seeing it in the marketplace is not a license.
          assert.equal(
            (await adopt(course.courseVersionId)).response.status,
            422,
          );
          const placed = accepted(
            await order(
              { agreementId: listing.agreementId, priceId },
              'course',
            ),
          );
          // The buyer cannot issue its own license.
          const own = await issue(placed);
          assert.ok([403, 404].includes(own.response.status));
          assert.deepEqual(await held(), []);
          as(owner);
          accepted(await issue(placed));
          as(school);
          assert.deepEqual(await held(), [[course.courseVersionId, true]]);
          // Its owner has no license to order from itself.
          as(owner);
          const itself = await client.POST(
            '/api/v1/organizations/{organizationId}/curriculum-purchases',
            {
              ...organization,
              body: {
                agreementId: listing.agreementId,
                priceId,
                idempotencyKey: 'order-itself',
              },
            },
          );
          assert.equal(itself.response.status, 422);
        },
      );

      const lessons = () =>
        client.GET('/api/v1/curriculum/versions/{courseVersionId}/lessons', {
          params: { path: { courseVersionId: course.courseVersionId } },
        });
      let staffFile = { lessonId: '', assetId: '' };
      const openStaffFile = () =>
        client.POST(
          '/api/v1/curriculum/lessons/{lessonId}/staff-files/{assetId}/download',
          { params: { path: staffFile } },
        );

      await context.test('the school plans a class from it', async () => {
        as(school);
        accepted(await adopt(course.courseVersionId));
        await giveSiteAddress(api!, school);
        await appointTeacher(api!, {
          organizationId: school.organizationId,
          operationId: school.operationId,
          classId,
          administrator: school,
          teacher: leader,
        });
        const [planned] = accepted(
          await client.GET('/api/v1/classes/{classId}/date-setup', inClass),
        ).plans;
        assert.equal(planned?.sessions.length, 6);
        assert.equal(planned.sessions[0]?.lessons.length, 1);
        const slots = [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({
          weekday,
          startTime: '18:00',
        }));
        const checked = accepted(
          await client.POST('/api/v1/classes/{classId}/date-checks', {
            ...inClass,
            body: {
              slots,
              firstDate: schoolDay(1),
              timezone: ZONE,
              planKey: planned.key,
            },
          }),
        );
        const created = await client.PUT(
          '/api/v1/classes/{classId}/session-patterns/{patternId}',
          {
            headers: atSchool,
            params: { path: { classId, patternId: randomUUID() } },
            body: {
              slots,
              timezone: ZONE,
              planKey: planned.key,
              dates: checked.items
                .filter((item) => item.chosen)
                .map(({ date, startTime, plannedSession }) => ({
                  date,
                  startTime,
                  ...(plannedSession ? { plannedSession } : {}),
                })),
            },
          },
        );
        assert.equal(accepted(created).sessions, 6);
        const work = accepted(
          await client.GET('/api/v1/classes/{classId}/planned-work', inClass),
        );
        assert.ok(work.assessments.length > 0);
        const quiz = work.assessments[0]!;
        as(leader);
        accepted(
          await client.POST(
            '/api/v1/classes/{classId}/assessment-administrations',
            {
              ...inClass,
              body: {
                assessmentVersionId: quiz.assessmentVersionId,
                opensAt: new Date().toISOString(),
                purpose: 'formative',
                requiresAccessGrant: false,
                requiresResultReview: false,
                idempotencyKey: 'licensed-quiz',
              },
            },
          ),
        );
      });

      await context.test(
        'the class leader opens guides and staff files through the license, and a learner cannot',
        async () => {
          as(leader);
          const read = accepted(await lessons());
          const lesson = read.items.find((item) => item.staffFiles.length)!;
          assert.ok(lesson, 'a lesson has a staff file');
          assert.ok(lesson.teacherGuide || lesson.facilitatorGuide);
          staffFile = {
            lessonId: lesson.lessonId,
            assetId: lesson.staffFiles[0]!.assetId,
          };
          const bytes = store.open(accepted(await openStaffFile()).url);
          assert.ok(
            packageFiles(COURSE).some((file) => bytes?.equals(file.bytes)),
          );
          as(learner);
          await joinClass(api!, {
            classId,
            personId: learner.personId,
            key: 'licensed',
          });
          for (const person of [learner, stranger]) {
            as(person);
            assert.equal((await lessons()).response.status, 404);
            assert.equal((await openStaffFile()).response.status, 404);
          }
          // Learners do get what is written for them.
          as(learner);
          const { items } = accepted(
            await client.GET(
              '/api/v1/classes/{classId}/curriculum/activities',
              { params: { path: { classId } } },
            ),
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
        },
      );

      await context.test(
        'one person who administers both does both halves, each in its own workspace',
        async () => {
          await giveOrganizationRole(api!, {
            organizationId: school.organizationId,
            roleCode: 'organization_administrator',
            administrator: school,
            person: owner,
          });
          const second = await offer(ANOTHER);
          const zero = await second.price('0.00');
          const { agreementId } = accepted(await second.list(zero));
          const placed = accepted(
            await order({ agreementId, priceId: zero }, 'another'),
          );
          accepted(await issue(placed));
          assert.equal((await held()).length, 2);
        },
      );
    } finally {
      store.stop();
      await api?.close();
    }
  },
);
