import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { validateCurriculumPlan } from '../../src/modules/programs/curriculum-plan.js';
import {
  accountMailbox,
  appointTeacher,
  approveLaunch,
  contextHeaders,
  createAccount,
  expectOk,
  foundSite,
  giveOrganizationRole,
  giveSiteAddress,
  grantAndAcceptRoles,
  joinClass,
  openClass,
  platformOperator,
  publishAdultProgram,
} from './support/builders.js';
import {
  communityClasses,
  communityClassPlan,
  curriculumAuthor,
  curriculumStore,
  packageFiles,
} from './support/curriculum-package.js';
import { disposableRun, startDisposableApi } from './support/disposable-api.js';

const ZONE = 'America/New_York';
const TAUGHT = 'shcu-ai-everyday';

const planOf = (name: (typeof communityClasses)[number]) =>
  validateCurriculumPlan(JSON.parse(communityClassPlan(name).toString()));
const inSeconds = (seconds: number) =>
  new Date(Date.now() + seconds * 1000).toISOString();
const schoolDay = (offset: number) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: ZONE,
    dateStyle: 'short',
  }).format(new Date(Date.now() + offset * 86_400_000));

void test(
  'All five community courses can be published and planned, and an adult goes through one class of them from the public page to a certificate',
  disposableRun,
  async (context) => {
    const store = curriculumStore();
    const mailbox = accountMailbox();
    const api = await startDisposableApi({
      database: 'becomuna_test_community_courses',
      poolMax: 2,
      app: { ...store.options, ...mailbox.options },
    });
    try {
      store.start();
      const { client, credentials } = api;
      const as = (person?: { credential: string }) =>
        credentials.replace(person?.credential ?? '');
      const school = await foundSite(api, mailbox, {
        email: 'school@example.test',
        siteName: 'Family Life Site',
      });
      const { organizationId, operationId, siteId } = school;
      await approveLaunch(api, school, await platformOperator(api));
      const account = async (givenName: string) => {
        const { personId, credential } = await createAccount(api, mailbox, {
          email: `${givenName.toLowerCase()}@example.test`,
          purpose: 'personal',
          givenName,
          familyName: 'Rivera',
        });
        return { personId, credential: credential ?? '' };
      };
      const leader = await account('Grace');
      const learner = await account('Lena');
      const stranger = await account('Sam');
      await giveOrganizationRole(api, {
        organizationId,
        roleCode: 'registrar',
        administrator: school,
        person: school,
      });
      await grantAndAcceptRoles(
        {
          client,
          signIn: () => {
            as(school);
            return Promise.resolve({} as never);
          },
        },
        {
          organizationId,
          operationId,
          grantor: 'school',
          grantee: 'school',
          personId: school.personId,
          grants: (['credential_author', 'credential_approver'] as const).map(
            (roleCode) => ({
              assignmentId: randomUUID(),
              roleCode,
              scopeKind: 'operation' as const,
              scopeId: operationId,
            }),
          ),
        },
      );
      const headers = contextHeaders(organizationId);

      as(school);
      const author = curriculumAuthor(api, store, school);
      const courses = new Map<string, string>();
      for (const name of communityClasses)
        await context.test(`${name} is imported and published`, async () => {
          as(school);
          const { importId } = expectOk(
            'import',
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
          const read = expectOk(
            'lessons',
            await client.GET(
              '/api/v1/curriculum/versions/{courseVersionId}/lessons',
              { params: { path: { courseVersionId } } },
            ),
          );
          const plan = planOf(name);
          assert.deepEqual(
            read.items.map((lesson) => lesson.title),
            plan.lessons.map((lesson) => lesson.title),
          );
          assert.deepEqual(
            read.deliveryPlans.map((delivery) => delivery.sessions.length),
            plan.courses[0]!.deliveryPlans.map(
              (delivery) => delivery.sessions.length,
            ),
          );
          courses.set(name, courseVersionId);
        });
      assert.equal(courses.size, communityClasses.length);

      as(school);
      await giveSiteAddress(api, school);
      const program = await publishAdultProgram(api, {
        organizationId,
        siteId,
        title: 'AI for Everyday Life',
        key: 'community',
        admission: 'direct',
      });
      const { deploymentId } = expectOk(
        'program placement',
        await client.POST('/api/v1/deployments', {
          headers,
          body: {
            operationId,
            offeringVersionId: program.offeringVersionId,
            name: 'AI for Everyday Life',
            startsAt: inSeconds(-86_400),
            endsAt: inSeconds(60 * 86_400),
            idempotencyKey: 'community-placement',
          },
        }),
      );
      const { classId } = await openClass(api, {
        deploymentId,
        title: 'AI for Everyday Life, evening',
        key: 'community',
        deliveryMode: 'onsite',
        sessionCount: 0,
        startsInDays: 0,
      });
      const inClass = { headers, params: { path: { classId } } };
      const publicClass = async () =>
        expectOk(
          'public page',
          await client.GET('/api/v1/public/programs/{programId}', {
            params: { path: { programId: program.programId } },
          }),
        ).offerings[0]?.classes.find((item) => item.classId === classId);
      const registration = async (id = classId) =>
        expectOk(
          'registration',
          await client.GET('/api/v1/classes/{classId}/registration', {
            params: { path: { classId: id } },
          }),
        );

      await context.test('its sessions are planned', async () => {
        expectOk(
          'adoption',
          await client.POST('/api/v1/classes/{classId}/curriculum-adoptions', {
            ...inClass,
            body: {
              courseVersionId: courses.get(TAUGHT)!,
              idempotencyKey: 'community-adoption',
            },
          }),
        );
        await appointTeacher(api, {
          organizationId,
          operationId,
          classId,
          administrator: school,
          teacher: leader,
        });
        as(school);
        const [planned] = expectOk(
          'date setup',
          await client.GET('/api/v1/classes/{classId}/date-setup', inClass),
        ).plans;
        assert.ok(planned);
        const slots = [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({
          weekday,
          startTime: '18:00',
        }));
        const checked = expectOk(
          'date check',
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
        const placed = expectOk(
          'dates',
          await client.PUT(
            '/api/v1/classes/{classId}/session-patterns/{patternId}',
            {
              headers: contextHeaders(organizationId, operationId),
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
          ),
        );
        assert.equal(placed.sessions, 6);
      });

      await context.test(
        'someone signed out reads when and where it meets, without the street',
        async () => {
          as();
          const shown = await publicClass();
          assert.ok(shown, 'the class is on the public page');
          assert.equal(shown.meetings.timeZone, ZONE);
          assert.equal(shown.meetings.sessions, 6);
          assert.equal(shown.meetings.times.length, 6);
          assert.equal(shown.meetings.times[0]?.startTime, '18:00');
          assert.deepEqual(
            shown.meetings.places.map((place) => [place.town, place.address]),
            [['Oakland', null]],
          );
          assert.equal(
            (
              await client.GET('/api/v1/classes/{classId}/registration', {
                params: { path: { classId } },
              })
            ).response.status,
            401,
          );
        },
      );

      let classEnrollmentId = '';
      await context.test(
        'the learner registers, and then sees the address and until when to finish',
        async () => {
          as(learner);
          const before = await registration();
          assert.equal(before.meetings?.sessions, 6);
          assert.equal(before.meetings?.places[0]?.address, null);
          ({ classEnrollmentId } = await joinClass(api, {
            classId,
            personId: learner.personId,
            key: 'community',
          }));
          const { meetings } = await registration();
          assert.match(
            meetings?.places[0]?.address ?? '',
            /^12 Harbor Street, Oakland/,
          );
          const days =
            (Date.parse(meetings?.finishBy ?? '') - Date.now()) / 86_400_000;
          assert.ok(days > 43 && days < 45, String(days));
        },
      );

      await context.test(
        'a practice quiz shows its score as soon as it is handed in',
        async () => {
          as(leader);
          const quiz = expectOk(
            'planned work',
            await client.GET('/api/v1/classes/{classId}/planned-work', inClass),
          ).assessments[0]!;
          const { administrationId } = expectOk(
            'quiz',
            await client.POST(
              '/api/v1/classes/{classId}/assessment-administrations',
              {
                ...inClass,
                body: {
                  assessmentVersionId: quiz.assessmentVersionId,
                  opensAt: inSeconds(-60),
                  purpose: 'formative',
                  requiresAccessGrant: false,
                  requiresResultReview: false,
                  idempotencyKey: 'community-quiz',
                },
              },
            ),
          );
          expectOk(
            'open quiz',
            await client.POST(
              '/api/v1/assessment-administrations/{administrationId}/open',
              { headers, params: { path: { administrationId } } },
            ),
          );
          as(learner);
          const { attemptId } = expectOk(
            'attempt',
            await client.POST(
              '/api/v1/assessment-administrations/{administrationId}/attempts',
              {
                params: { path: { administrationId } },
                body: {
                  enrollmentId: classEnrollmentId,
                  idempotencyKey: 'community-attempt',
                },
              },
            ),
          );
          const attempt = { params: { path: { attemptId } } };
          const { items } = expectOk(
            'questions',
            await client.GET(
              '/api/v1/assessment-attempts/{attemptId}/items',
              attempt,
            ),
          );
          const { questions } = planOf(TAUGHT)
            .lessons.flatMap((lesson) => lesson.assessments ?? [])
            .find((item) => item.title === quiz.title)!;
          assert.equal(items.length, questions.length);
          // Every answer is right but the last, which is left blank.
          for (const [index, asked] of questions.slice(0, -1).entries()) {
            const answer = (asked as { answer?: unknown }).answer;
            expectOk(
              asked.key,
              await client.POST(
                '/api/v1/assessment-attempts/{attemptId}/items/{itemId}/responses',
                {
                  params: { path: { attemptId, itemId: items[index]!.itemId } },
                  body: {
                    expectedRevision: 0,
                    response: {
                      value: Array.isArray(answer)
                        ? (answer as string[])
                        : String(answer),
                    },
                    idempotencyKey: `community-answer-${index}`,
                  },
                },
              ),
            );
          }
          expectOk(
            'blank answer',
            await client.POST(
              '/api/v1/assessment-attempts/{attemptId}/items/{itemId}/responses',
              {
                params: { path: { attemptId, itemId: items.at(-1)!.itemId } },
                body: {
                  expectedRevision: 0,
                  response: { value: '' },
                  idempotencyKey: 'community-answer-blank',
                },
              },
            ),
          );
          const results = async () =>
            expectOk(
              'results',
              await client.GET(
                '/api/v1/classes/{classId}/my-assessment-results',
                { params: { path: { classId } } },
              ),
            ).items;
          assert.deepEqual(await results(), []);
          expectOk(
            'hand in',
            await client.POST(
              '/api/v1/assessment-attempts/{attemptId}/submit',
              attempt,
            ),
          );
          const [result] = await results();
          assert.deepEqual(
            [Number(result?.points), Number(result?.maxPoints)],
            [questions.length - 1, questions.length],
          );
          assert.equal(
            result?.questions[0]?.explanation,
            questions[0]?.explanation,
          );
          as(stranger);
          assert.deepEqual(await results(), []);
        },
      );

      await context.test(
        'a certificate published after the class was finished still reaches the learner',
        async () => {
          as(school);
          const { policyId } = expectOk(
            'completion policy',
            await client.POST('/api/v1/completion-policies', {
              body: {
                ownerId: organizationId,
                code: 'community-open',
                revision: 1,
                requiresCourseCompletion: false,
                requiresVerifiedTime: false,
                rules: { recognition: 'noncredit' },
                idempotencyKey: 'community-policy',
              },
            }),
          );
          expectOk(
            'policy adoption',
            await client.POST(
              '/api/v1/classes/{classId}/completion-policy-adoptions',
              {
                ...inClass,
                body: { policyId, idempotencyKey: 'community-policy-adopted' },
              },
            ),
          );
          expectOk(
            'completion',
            await client.POST(
              '/api/v1/class-enrollments/{classEnrollmentId}/completion',
              {
                headers,
                params: { path: { classEnrollmentId } },
                body: {
                  policyId,
                  result: { status: 'completed' },
                  idempotencyKey: 'community-completion',
                },
              },
            ),
          );
          const wallet = async () =>
            expectOk(
              'awards',
              await client.GET('/api/v1/my-learning/credentials', {
                params: { query: {} },
              }),
            ).items;
          as(learner);
          assert.deepEqual(await wallet(), []);

          as(school);
          const drafted = await client.POST(
            '/api/v1/classes/{classId}/credential-versions',
            {
              ...inClass,
              body: {
                revision: 1,
                title: 'AI for Everyday Life',
                kind: 'completion_certificate',
                idempotencyKey: 'community-certificate',
              },
            },
          );
          assert.equal(
            drafted.response.status,
            201,
            JSON.stringify(drafted.error),
          );
          const publish = () =>
            client.POST(
              '/api/v1/classes/{classId}/credential-versions/{versionId}/transition',
              {
                headers,
                params: {
                  path: { classId, versionId: drafted.data!.versionId },
                },
                body: { state: 'published' },
              },
            );
          as(learner);
          assert.equal((await publish()).response.status, 404);
          as(school);
          expectOk('publish certificate', await publish());

          as(learner);
          const awards = await wallet();
          assert.deepEqual(
            awards.map((item) => [item.title, item.status, item.timeZone]),
            [['AI for Everyday Life', 'current', ZONE]],
          );
          as(stranger);
          assert.deepEqual(await wallet(), []);
          as();
          const checked = expectOk(
            'public check',
            await client.GET('/api/v1/public/credentials/{code}', {
              params: { path: { code: awards[0]?.verificationCode ?? '' } },
            }),
          );
          assert.deepEqual(
            [checked.status, checked.timeZone, checked.recipientName],
            ['current', ZONE, null],
          );
        },
      );

      await context.test(
        'learners can still study after the last day, and nobody can join any more',
        async () => {
          as(school);
          const endsAt = Date.now() + 8000;
          const { classId: ended } = expectOk(
            'short class',
            await client.POST('/api/v1/classes', {
              body: {
                deploymentId,
                title: 'Ends today',
                deliveryMode: 'self_paced',
                sessionCount: 0,
                startsAt: inSeconds(-3600),
                endsAt: new Date(endsAt).toISOString(),
                idempotencyKey: 'community-short',
              },
            }),
          );
          expectOk(
            'short class registration',
            await client.POST('/api/v1/classes/{classId}/registration', {
              params: { path: { classId: ended } },
              body: {
                open: true,
                audience: 'open',
                idempotencyKey: 'community-short-registration',
              },
            }),
          );
          as(learner);
          const joined = await joinClass(api, {
            classId: ended,
            personId: learner.personId,
            key: 'community-short',
          });
          await delay(Math.max(0, endsAt + 1000 - Date.now()));
          const study = () =>
            client.POST(
              '/api/v1/class-enrollments/{enrollmentId}/study-sessions',
              {
                params: { path: { enrollmentId: joined.classEnrollmentId } },
                body: {
                  clientId: randomUUID(),
                  idempotencyKey: 'community-late-study',
                },
              },
            );
          const started = await study();
          assert.equal(
            started.response.status,
            201,
            JSON.stringify(started.error),
          );
          as(stranger);
          assert.equal((await study()).response.status, 404);
          const late = await client.POST('/api/v1/class-enrollments', {
            body: {
              classId: ended,
              personId: stranger.personId,
              creditMode: 'noncredit',
              idempotencyKey: 'community-too-late',
            },
          });
          assert.equal(late.response.status, 422, JSON.stringify(late.error));
        },
      );
    } finally {
      store.stop();
      await api.close();
    }
  },
);
