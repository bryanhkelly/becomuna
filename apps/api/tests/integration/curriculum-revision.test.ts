import assert from 'node:assert/strict';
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
  publishCurriculum,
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
  'A course written by hand gets its next version from the published one, keeping what its lessons hold, while classes stay on theirs',
  disposableRun,
  async () => {
    const store = curriculumStore();
    const mailbox = accountMailbox();
    let api: DisposableApi | undefined;
    try {
      api = await startDisposableApi({
        database: 'becomuna_test_curriculum_revision',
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
      const { personId, credential } = await createAccount(api, mailbox, {
        email: 'teacher@example.test',
        purpose: 'personal',
        givenName: 'Grace',
        familyName: 'Hopper',
      });
      const teacher = { personId, credential: credential ?? '' };
      const { organizationId, operationId } = founder;
      const headers = { 'X-Becomuna-Organization': organizationId };

      as(founder);
      const author = curriculumAuthor(api, store, founder);
      const handout = await author.upload(
        Buffer.from('%PDF-1.4 handout'),
        'application/pdf',
      );
      const { courseVersionId: first } = await publishCurriculum(api, {
        organizationId,
        operationId,
        key: 'revision-first',
        draft: {
          title: 'Budgeting',
          code: 'BUD-1',
          revision: 1,
          // Two units may have one name; they stay two.
          units: ['Practice', 'Practice'].map((title, unit) => ({
            title,
            lessons: [
              {
                title: `Lesson ${unit + 1}`,
                activities: [
                  {
                    title: 'Read',
                    kind: 'reading',
                    ...(unit ? {} : { assetId: handout.uploadId }),
                  },
                  { title: 'Talk', kind: 'discussion' },
                ],
              },
            ],
          })),
        },
      });

      const outline = (courseVersionId: string, staff = true) =>
        client.GET('/api/v1/curriculum/versions/{courseVersionId}/outline', {
          ...(staff ? { headers } : {}),
          params: { path: { courseVersionId } },
        });
      const lessons = async (courseVersionId: string) =>
        accepted(
          await client.GET(
            '/api/v1/curriculum/versions/{courseVersionId}/lessons',
            { headers, params: { path: { courseVersionId } } },
          ),
        );
      const write = async (lessonId: string, words: string) => {
        const lesson = (await lessons(second)).items.find(
          (item) => item.lessonId === lessonId,
        )!;
        return client.PUT('/api/v1/curriculum/lessons/{lessonId}/content', {
          headers,
          params: { path: { lessonId } },
          body: {
            expectedRevision: lesson.revision,
            teacherGuide: `Guide: ${words}`,
            facilitatorGuide: `Room: ${words}`,
            activities: lesson.activities.map(({ activityId }) => ({
              activityId,
              instructions: words,
              link: 'https://example.test/read',
            })),
          },
        });
      };
      const { deploymentId } = await offerProgram(api, {
        operationId,
        title: 'Money',
        key: 'revision',
      });
      const { classId } = await openClass(api, {
        deploymentId,
        title: 'Money in the evening',
        key: 'revision',
      });
      await appointTeacher(api, {
        organizationId,
        operationId,
        classId,
        administrator: founder,
        teacher,
      });
      as(founder);
      accepted(
        await client.POST('/api/v1/classes/{classId}/curriculum-adoptions', {
          headers,
          params: { path: { classId } },
          body: { courseVersionId: first, idempotencyKey: 'revision-adopt' },
        }),
      );

      const made = accepted(await outline(first));
      assert.equal(made.blockedBy, null);
      assert.deepEqual(
        made.units.map((unit) => [
          unit.title,
          unit.lessons.map((lesson) => lesson.title),
        ]),
        [
          ['Practice', ['Lesson 1']],
          ['Practice', ['Lesson 2']],
        ],
      );
      const kept = made.units.map((unit) => ({
        title: unit.title,
        lessons: unit.lessons.map((lesson) => ({
          fromLessonId: lesson.lessonId,
          title: lesson.title,
          activities: lesson.activities.map((activity) => ({
            fromActivityId: activity.activityId,
            title: activity.title,
            kind: activity.kind as 'reading',
          })),
        })),
      }));
      const revise = (
        courseVersionId: string,
        units: Parameters<typeof request>[1],
        idempotencyKey: string,
        staff = true,
      ) => request(courseVersionId, units, idempotencyKey, staff);
      const request = (
        courseVersionId: string,
        units: {
          title: string;
          lessons: {
            fromLessonId?: string;
            title: string;
            activities: {
              fromActivityId?: string;
              title: string;
              kind: 'reading';
            }[];
          }[];
        }[],
        idempotencyKey: string,
        staff: boolean,
      ) =>
        client.POST('/api/v1/curriculum/versions/{courseVersionId}/revisions', {
          ...(staff ? { headers } : {}),
          params: { path: { courseVersionId } },
          body: { operationId, title: 'Budgeting', units, idempotencyKey },
        });

      // Not for a teacher of its class, another school or anyone signed out.
      for (const [person, staff] of [
        [teacher, true],
        [stranger, false],
      ] as const) {
        as(person);
        assert.equal((await outline(first, staff)).response.status, 404);
        assert.equal(
          (await revise(first, kept, 'revise-not-mine', staff)).response.status,
          404,
        );
      }
      credentials.replace('');
      assert.equal((await outline(first)).response.status, 401);
      assert.equal(
        (await revise(first, kept, 'revise-signed-out')).response.status,
        401,
      );

      // A lesson counts once, and only one of this version.
      as(founder);
      assert.equal(
        (await revise(first, [...kept, kept[0]!], 'revise-twice')).response
          .status,
        422,
      );
      assert.equal(
        (
          await revise(
            first,
            [
              {
                title: 'Elsewhere',
                lessons: [{ ...kept[0]!.lessons[0]!, fromLessonId: classId }],
              },
            ],
            'revise-elsewhere',
          )
        ).response.status,
        422,
      );

      const next = accepted(await revise(first, kept, 'revise-second'));
      const second = next.courseVersionId;
      assert.deepEqual(
        [next.revision, next.state, next.unitCount],
        [2, 'draft', 2],
      );
      assert.deepEqual(
        accepted(await revise(first, kept, 'revise-second')),
        next,
      );
      const again = await revise(first, kept, 'revise-another');
      assert.equal(again.response.status, 422);
      assert.match(again.error?.message ?? '', /already has a draft/);
      assert.equal(accepted(await outline(first)).blockedBy, 'draft');

      const draft = accepted(await outline(second));
      const [one, two] = draft.units.map((unit) => unit.lessons[0]!);
      assert.notEqual(one!.lessonId, made.units[0]!.lessons[0]!.lessonId);
      accepted(await write(one!.lessonId, 'Bring a receipt.'));
      accepted(await write(two!.lessonId, 'Compare notes.'));

      const publish = async (courseVersionId: string, key: string) => {
        accepted(
          await client.POST('/api/v1/curriculum/reviews', {
            headers,
            body: {
              operationId,
              courseVersionId,
              decision: 'approved',
              idempotencyKey: `${key}-review`,
            },
          }),
        );
        // Publishing needs the right to every file, so the handout came along.
        return accepted(
          await client.POST('/api/v1/curriculum/publications', {
            headers,
            body: {
              operationId,
              courseVersionId,
              idempotencyKey: `${key}-publish`,
            },
          }),
        );
      };
      await publish(second, 'second');
      assert.equal(accepted(await outline(first)).blockedBy, 'later_version');
      const files = (courseVersionId: string) =>
        api!.database.read(
          `SELECT count(*)::text FROM course_units u JOIN lessons l ON l.unit_id=u.id
             JOIN activities a ON a.lesson_id=l.id JOIN activity_assets f ON f.activity_id=a.id
            WHERE u.course_version_id='${courseVersionId}'`,
        );
      assert.equal(files(second), files(first));

      // The third drops a lesson, moves another first and adds a new one.
      const third = accepted(
        await revise(
          second,
          [
            {
              title: 'Start',
              lessons: [
                {
                  fromLessonId: two!.lessonId,
                  title: 'Lesson 2, renamed',
                  activities: [
                    {
                      fromActivityId: two!.activities[1]!.activityId,
                      title: 'Talk it over',
                      kind: 'reading',
                    },
                  ],
                },
                {
                  title: 'New lesson',
                  activities: [{ title: 'New', kind: 'reading' }],
                },
              ],
            },
          ],
          'revise-third',
        ),
      );
      assert.equal(third.revision, 3);
      const written = await lessons(third.courseVersionId);
      assert.equal(written.editable, true);
      assert.deepEqual(
        written.items.map((item) => [
          item.title,
          item.teacherGuide,
          item.facilitatorGuide,
          item.activities.map((activity) => [
            activity.title,
            activity.instructions,
            activity.link,
          ]),
        ]),
        [
          [
            'Lesson 2, renamed',
            'Guide: Compare notes.',
            'Room: Compare notes.',
            [['Talk it over', 'Compare notes.', 'https://example.test/read']],
          ],
          ['New lesson', null, null, [['New', null, null]]],
        ],
      );

      // The class still teaches the first version, which has not changed.
      const taught = accepted(
        await client.GET('/api/v1/classes/{classId}/curriculum', {
          headers,
          params: { path: { classId } },
        }),
      );
      assert.match(JSON.stringify(taught), new RegExp(first));
      assert.deepEqual(accepted(await outline(first)).units, made.units);

      // An imported course gets its next version from its plan.
      const { importId } = accepted(
        await author.importPlan(await author.uploadJson(examplePlan())),
      );
      await author.loadFiles(importId, 'files', exampleFiles());
      await author.release(importId);
      const imported = (await author.view(importId)).courses[0]!
        .courseVersionId;
      accepted(await author.publish(imported));
      const planned = accepted(await outline(imported));
      assert.equal(planned.blockedBy, 'imported');
      const refused = await revise(
        imported,
        [
          {
            title: 'By hand',
            lessons: [
              { title: 'New', activities: [{ title: 'New', kind: 'reading' }] },
            ],
          },
        ],
        'revise-imported',
      );
      assert.equal(refused.response.status, 422);
      assert.match(refused.error?.message ?? '', /imported from a plan/);
    } finally {
      store.stop();
      await api?.close();
    }
  },
);
