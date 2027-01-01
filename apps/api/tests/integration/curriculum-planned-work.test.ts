import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import type { CurriculumPlan } from '../../src/modules/programs/curriculum-plan.js';
import type { GradingSettings } from '../../src/foundation/grading-settings.js';
import {
  accountMailbox,
  allowGrading,
  appointTeacher,
  approveLaunch,
  createAccount,
  foundSite,
  giveOrganizationRole,
  offerProgram,
  openClass,
  platformOperator,
} from './support/builders.js';
import {
  communityClassPlans,
  coursesUnlikeTheirPlan,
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

const DAY = 24 * 60 * 60 * 1000;
const EXPLANATION = 'Hazardous air starts at 301 on the scale.';

/** The example, saying everything a course can say about itself. */
function describedPlan(): CurriculumPlan {
  const plan = examplePlan();
  const [read, make] = plan.lessons;
  const [course] = plan.courses;
  const [quiz] = read!.assessments!;
  return {
    ...plan,
    lessons: [
      {
        ...read!,
        assessments: [
          {
            ...quiz!,
            questions: quiz!.questions.map((asked) =>
              asked.kind === 'numeric'
                ? { ...asked, explanation: EXPLANATION, objectives: [1] }
                : asked,
            ),
          },
        ],
      },
      { ...make!, required: false },
    ],
    courses: [
      {
        ...course!,
        language: 'es',
        details: {
          description: 'Lea el aire y haga un plan.',
          audience: 'Adults',
          minutes: 180,
          recommendedCredits: 0.5,
          aiAssisted: true,
        },
        deliveryPlans: [
          ...course!.deliveryPlans.map((delivery) => ({
            ...delivery,
            minutes: 180,
          })),
          {
            key: 'mixed',
            mode: 'blended',
            sessions: [
              {
                key: 'call',
                title: 'Video call',
                minutes: 45,
                place: 'online',
                lessonKeys: [read!.key],
              },
            ],
            requiredAssetKeys: [],
            optionalAssetKeys: [],
          },
        ],
      },
    ],
  };
}

const inDays = (days: number) =>
  new Date(Date.now() + days * DAY).toISOString();

/** The data of an accepted request, or its refusal as the failure. */
function accepted<T>(result: { data?: T | undefined; error?: unknown }): T {
  assert.ok(result.data, JSON.stringify(result.error));
  return result.data;
}

void test(
  'The quiz, assignment, rubric and grading rules of the example package reach a class: a learner takes the quiz and hands in the plan, a teacher scores both, and the grade follows the planned weights; answer keys stay with authors and scorers',
  disposableRun,
  async (context) => {
    const store = curriculumStore();
    const mailbox = accountMailbox();
    let api: DisposableApi | undefined;
    try {
      api = await startDisposableApi({
        database: 'becomuna_test_curriculum_planned_work',
        poolMax: 2,
        app: { ...store.options, ...mailbox.options },
      });
      store.start();
      const { client, credentials, database } = api;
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
      for (const person of [stranger, founder]) {
        await giveOrganizationRole(api, {
          organizationId: person.organizationId,
          roleCode: 'registrar',
          administrator: person,
          person,
        });
      }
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
      const learner = await account('learner@example.test', 'Ada');

      const { organizationId, operationId } = founder;
      const headers = { 'X-Becomuna-Organization': organizationId };
      const plan = describedPlan();
      const quiz = plan.lessons[0]!.assessments![0]!;
      const task = plan.lessons[1]!.assignments![0]!;
      const { bands, ...rules } = plan.courses[0]!.grading!;

      as(founder);
      const author = curriculumAuthor(api, store, founder);
      const { importId } = accepted(
        await author.importPlan(await author.uploadJson(plan)),
      );
      const [draft] = (await author.view(importId)).courses;
      assert.deepEqual(
        [draft?.assignmentCount, draft?.assessmentCount],
        [1, 1],
      );
      const courseVersionId = draft!.courseVersionId;
      const plannedWork = () =>
        client.GET(
          '/api/v1/curriculum/versions/{courseVersionId}/planned-work',
          { headers, params: { path: { courseVersionId } } },
        );

      await context.test('an author reads the plan with its keys', async () => {
        const work = accepted(await plannedWork());
        assert.deepEqual(
          work.lessons.map((lesson) => [
            lesson.title,
            lesson.assignments.map((item) => item.title),
            lesson.assessments.map((item) => [item.title, item.points]),
          ]),
          [
            ['Read the Air Quality Index', [], [[quiz.title, '10']]],
            ['Make a smoke-day plan', [task.title], []],
          ],
        );
        assert.deepEqual(
          work.lessons[0]!.assessments[0]!.questions.flatMap((asked) =>
            asked.explanation ? [[asked.explanation, asked.objectives]] : [],
          ),
          [[EXPLANATION, [1]]],
        );
        const about = accepted(
          await client.GET(
            '/api/v1/curriculum/versions/{courseVersionId}/lessons',
            { params: { path: { courseVersionId } } },
          ),
        );
        assert.deepEqual(about.course, {
          language: 'es',
          description: 'Lea el aire y haga un plan.',
          audience: 'Adults',
          prerequisites: null,
          minutes: 180,
          recommendedCredits: '0.5',
          aiAssisted: true,
        });
        assert.deepEqual(
          about.items.map((lesson) => lesson.required),
          [true, false],
        );
        const mixed = about.deliveryPlans.at(-1);
        assert.deepEqual(
          [mixed?.minutes, mixed?.sessions[0]?.place],
          [null, 'online'],
        );
        assert.deepEqual(
          [
            about.deliveryPlans[0]?.minutes,
            about.deliveryPlans[0]?.sessions[0]?.place,
          ],
          [180, null],
        );
        assert.deepEqual(
          work.lessons[0]!.assessments[0]!.questions.map((asked) => [
            asked.kind,
            asked.answers,
          ]),
          [
            ['numeric', ['301']],
            ['single-choice', ['Orange']],
            ['multiple-choice', ['People with asthma', 'Older adults']],
            ['true-false', ['True']],
            [
              'long-text',
              ['Stay indoors, close the windows, and follow their care plan.'],
            ],
          ],
        );
        assert.deepEqual(work.grading?.bands, bands);
        assert.equal(work.grading?.settings.missing, 'zero');
        assert.equal(work.grading?.settings.ungraded, 'block');
        // Authors elsewhere and learners cannot tell that the course exists.
        for (const person of [stranger, learner]) {
          as(person);
          const refused = await client.GET(
            '/api/v1/curriculum/versions/{courseVersionId}/planned-work',
            { params: { path: { courseVersionId } } },
          );
          assert.equal(refused.response.status, 404);
        }
        as(founder);
      });

      // Questions and quizzes wait in the question bank as drafts until the
      // course is published.
      const banked = (state = 'published') =>
        database.read(
          `SELECT (SELECT count(*) FROM item_banks WHERE owner_id='${organizationId}')||' '||
             (SELECT count(*) FROM item_versions v JOIN assessment_items i ON i.id=v.item_id
                JOIN item_banks b ON b.id=i.bank_id
               WHERE v.state='${state}' AND b.owner_id='${organizationId}')||' '||
             (SELECT count(*) FROM assessment_versions v JOIN assessments a ON a.id=v.assessment_id
               WHERE v.state='${state}' AND a.owner_id='${organizationId}')`,
        );
      assert.equal(banked(), '1 0 0');
      assert.equal(banked('draft'), '1 5 1');
      assert.equal(coursesUnlikeTheirPlan(database), '');
      // So do the records of every community class, in an organization of its own.
      as(stranger);
      const visitor = curriculumAuthor(api, store, stranger);
      for (const bytes of communityClassPlans) {
        accepted(
          await visitor.importPlan(
            await visitor.upload(bytes, 'application/json'),
          ),
        );
      }
      assert.equal(coursesUnlikeTheirPlan(database), '');
      const theirs = database.read(
        `SELECT count(*) FROM courses WHERE publisher_id='${stranger.organizationId}'`,
      );
      assert.equal(theirs, String(communityClassPlans.length));
      as(founder);

      await author.loadFiles(importId, 'files', exampleFiles());
      await author.release(importId);
      assert.equal(banked(), '1 5 1');
      accepted(await author.publish(courseVersionId));
      assert.equal(banked(), '1 5 1');

      const { deploymentId } = await offerProgram(api, {
        operationId,
        title: plan.title,
        key: 'planned-work',
      });
      const { classId } = await openClass(api, {
        deploymentId,
        title: plan.title,
        key: 'planned-work',
      });
      const inClass = { headers, params: { path: { classId } } };
      /** The quiz work that waits for someone, as `kind/state`. */
      const quizWork = async (person: { credential: string }) => {
        as(person);
        const today = new Date().toISOString().slice(0, 10);
        const startsAt = `${today}T00:00:00.000Z`;
        const { items } = accepted(
          await client.GET('/api/v1/me/work-items', {
            headers: person === teacher ? headers : {},
            params: {
              query: {
                today,
                startsAt,
                endsAt: new Date(Date.parse(startsAt) + DAY).toISOString(),
              },
            },
          }),
        );
        return items.filter((item) =>
          ['assessments', 'scoring', 'results'].includes(item.kind),
        );
      };
      const kinds = async (person: { credential: string }) =>
        (await quizWork(person)).map((item) =>
          [item.kind, item.state].filter(Boolean).join('/'),
        );
      const lastQuiz = async () => {
        as(learner);
        return accepted(await client.GET('/api/v1/me/learning')).classes.find(
          (item) => item.classId === classId,
        )?.lastAssessment;
      };
      const classWork = () =>
        client.GET('/api/v1/classes/{classId}/planned-work', inClass);
      /** What someone reads as their own released results in the class. */
      const readResults = (person: { credential: string }) => {
        as(person);
        return client.GET('/api/v1/classes/{classId}/my-assessment-results', {
          params: { path: { classId } },
        });
      };
      const results = async (person: { credential: string }) =>
        accepted(await readResults(person)).items;
      const add = (assignmentIds: string[]) =>
        client.POST('/api/v1/classes/{classId}/planned-work/assignments', {
          ...inClass,
          body: { assignmentIds },
        });

      // A class without the course has no planned work.
      const nothing = accepted(await classWork());
      assert.deepEqual(
        [nothing.grading, nothing.assignments, nothing.assessments],
        [null, [], []],
      );
      accepted(
        await client.POST('/api/v1/classes/{classId}/curriculum-adoptions', {
          ...inClass,
          body: { courseVersionId, idempotencyKey: 'planned-work-adopt' },
        }),
      );

      // A teacher of the class, appointed by its administrator.
      const roleAssignmentId = await appointTeacher(api, {
        organizationId,
        operationId,
        classId,
        administrator: founder,
        teacher,
      });
      as(learner);
      const { classEnrollmentId } = accepted(
        await client.POST('/api/v1/class-enrollments', {
          body: {
            classId,
            personId: learner.personId,
            creditMode: 'noncredit',
            idempotencyKey: 'planned-work-join',
          },
        }),
      );

      await context.test('the office sets the planned grading', async () => {
        as(founder);
        accepted(
          await client.PUT(
            '/api/v1/organizations/{organizationId}/official-records/{operationId}',
            {
              headers,
              params: { path: { organizationId, operationId } },
              body: {
                enabled: true,
                reviewerName: 'Mary Jackson',
                reviewerRole: 'Registrar',
                // Never ahead of the school's own day, west of UTC.
                reviewedOn: new Date(Date.now() - DAY)
                  .toISOString()
                  .slice(0, 10),
                idempotencyKey: 'planned-work-records',
              },
            },
          ),
        );
        const { grading, gradingConfigured } = accepted(await classWork());
        assert.equal(gradingConfigured, false);
        assert.deepEqual(grading?.bands, bands);
        accepted(
          await client.POST(
            '/api/v1/classes/{classId}/period-grading-policies',
            {
              ...inClass,
              body: {
                operationId,
                name: 'Air quality basics',
                bands: bands!,
                validFrom: inDays(-1),
                validTo: inDays(40),
                settings: rules as GradingSettings,
                idempotencyKey: 'planned-work-grading',
              },
            },
          ),
        );
        assert.equal(accepted(await classWork()).gradingConfigured, true);
      });

      let assignmentId = '';
      await context.test(
        'a teacher sees and adds the planned work',
        async () => {
          as(teacher);
          const work = await classWork();
          const { assignments, assessments } = accepted(work);
          assert.deepEqual(
            assignments.map((item) => [
              item.title,
              item.points,
              item.gradeCategory,
              item.state,
              item.rubric.map((criterion) => criterion.points),
            ]),
            [[task.title, '20', 'plan', 'planned', ['5', '10', '5']]],
          );
          assert.deepEqual(
            assessments.map((item) => [
              item.title,
              item.points,
              item.questionCount,
              item.administrationCount,
            ]),
            [[quiz.title, '10', 5, 0]],
          );
          // The teacher finds which course the class follows, as its lesson
          // guides need. Nobody outside the class does.
          const course = () =>
            client.GET('/api/v1/classes/{classId}/curriculum', {
              params: { path: { classId } },
            });
          assert.equal(
            accepted(await course()).courseVersionId,
            courseVersionId,
          );
          as(stranger);
          assert.equal((await course()).response.status, 404);
          as(teacher);
          // Neither questions nor keys are part of what a teacher reads here.
          assert.doesNotMatch(JSON.stringify(work.data), /\b301\b|care plan/);
          assert.equal((await plannedWork()).response.status, 404);

          assignmentId = assignments[0]!.assignmentId;
          for (const person of [learner, stranger]) {
            as(person);
            assert.equal(
              (
                await client.GET('/api/v1/classes/{classId}/planned-work', {
                  params: { path: { classId } },
                })
              ).response.status,
              404,
            );
            const refused = await client.POST(
              '/api/v1/classes/{classId}/planned-work/assignments',
              {
                params: { path: { classId } },
                body: { assignmentIds: [assignmentId] },
              },
            );
            assert.ok([403, 404].includes(refused.response.status));
          }
          as(teacher);
          // One unknown assignment adds none of them.
          assert.equal(
            (await add([assignmentId, randomUUID()])).response.status,
            404,
          );
          assert.equal(
            accepted(await classWork()).assignments[0]?.state,
            'planned',
          );
          assert.deepEqual(accepted(await add([assignmentId])), {
            addedAssignmentIds: [assignmentId],
          });
          assert.deepEqual(accepted(await add([assignmentId])), {
            addedAssignmentIds: [],
          });
          assert.equal(
            accepted(await classWork()).assignments[0]?.state,
            'draft',
          );
        },
      );

      const staffAssignment = async () =>
        accepted(
          await client.GET(
            '/api/v1/classes/{classId}/staff-assignments',
            inClass,
          ),
        ).items[0]!;
      let rubric: { itemId: string; criteria: { id: string }[] };
      await context.test('publishing applies the rubric once', async () => {
        const added = await staffAssignment();
        assert.deepEqual(
          [added.title, added.instructions, added.dueAt],
          [task.title, task.instructions, null],
        );
        const publish = () =>
          client.POST('/api/v1/assignments/{assignmentId}/publish', {
            headers,
            params: { path: { assignmentId } },
            body: {
              revisionId: added.revisionId,
              maxPoints: '20',
              idempotencyKey: 'planned-work-publish',
            },
          });
        const { gradebookItemId } = accepted(await publish());
        const rubrics = async () =>
          accepted(
            await client.GET('/api/v1/classes/{classId}/rubrics', inClass),
          ).items;
        const [given] = await rubrics();
        assert.deepEqual(
          given?.criteria.map(({ title, description, points }) => ({
            title,
            description,
            points: Number(points),
          })),
          task.rubric,
        );
        const category = async () =>
          accepted(
            await client.GET(
              '/api/v1/classes/{classId}/gradebook-items',
              inClass,
            ),
          ).items.find((item) => item.id === gradebookItemId)?.gradeCategory;
        assert.equal(await category(), 'plan');

        // A rubric the teacher takes off stays off when publishing repeats.
        const setRubric = (criteria: { title: string; points: string }[]) =>
          client.PUT(
            '/api/v1/classes/{classId}/gradebook-items/{itemId}/rubric',
            {
              headers,
              params: { path: { classId, itemId: gradebookItemId } },
              body: { criteria, idempotencyKey: `rubric-${criteria.length}` },
            },
          );
        accepted(await setRubric([]));
        accepted(await publish());
        assert.deepEqual(await rubrics(), []);
        accepted(
          await setRubric(
            task.rubric!.map((criterion) => ({
              ...criterion,
              points: String(criterion.points),
            })),
          ),
        );
        rubric = (await rubrics())[0]!;
      });

      await context.test('the plan is handed in and scored', async () => {
        as(learner);
        const { submissionId } = accepted(
          await client.POST('/api/v1/assignments/{assignmentId}/submissions', {
            params: { path: { assignmentId } },
            body: {
              response: { text: 'We check the index at breakfast.' },
              idempotencyKey: 'planned-work-hand-in',
            },
          }),
        );
        const grade = (rubricPoints: string[]) =>
          client.POST('/api/v1/submissions/{submissionId}/grades', {
            headers,
            params: { path: { submissionId } },
            body: {
              points: '15',
              feedback: 'Add who to check on first.',
              expectedHead: 0,
              rubricScores: rubric.criteria.map(({ id }, index) => ({
                criterionId: id,
                points: rubricPoints[index]!,
              })),
              idempotencyKey: 'planned-work-grade',
            },
          });
        // Teaching the class is not enough to grade a learner in it.
        as(teacher);
        assert.equal((await grade(['5', '10', '0'])).response.status, 404);
        await allowGrading(api!, store, {
          organizationId,
          operationId,
          classEnrollmentId,
          administrator: founder,
          teacherId: teacher.personId,
          roleAssignmentId,
          key: 'planned-work',
        });
        as(teacher);
        // More than the plan gives a criterion is refused, and nothing is kept.
        assert.equal((await grade(['6', '9', '0'])).response.status, 422);
        const graded = accepted(await grade(['5', '10', '0']));
        accepted(
          await client.POST('/api/v1/grade-revisions/{revisionId}/release', {
            headers,
            params: { path: { revisionId: graded.revisionId } },
          }),
        );
      });

      await context.test('the quiz is given, taken and scored', async () => {
        const { assessmentVersionId } = accepted(await classWork())
          .assessments[0]!;
        const { administrationId } = accepted(
          await client.POST(
            '/api/v1/classes/{classId}/assessment-administrations',
            {
              ...inClass,
              body: {
                assessmentVersionId,
                opensAt: inDays(-1),
                purpose: quiz.purpose,
                requiresAccessGrant: false,
                requiresResultReview: true,
                idempotencyKey: 'planned-work-quiz',
              },
            },
          ),
        );
        accepted(
          await client.POST(
            '/api/v1/assessment-administrations/{administrationId}/open',
            { headers, params: { path: { administrationId } } },
          ),
        );
        assert.equal(
          accepted(await classWork()).assessments[0]?.administrationCount,
          1,
        );
        const { scoringAssignmentId } = accepted(
          await client.POST(
            '/api/v1/assessment-administrations/{administrationId}/scorers',
            {
              headers,
              params: { path: { administrationId } },
              body: {
                scorerId: teacher.personId,
                roleAssignmentId,
                validFrom: inDays(-1),
                idempotencyKey: 'planned-work-scorer',
              },
            },
          ),
        );

        // The learner is asked for exactly this quiz; nobody else is.
        const [asked, ...more] = await quizWork(learner);
        assert.deepEqual(more, []);
        assert.deepEqual(
          [asked?.kind, asked?.state, asked?.recordId, asked?.classId],
          ['assessments', null, administrationId, classId],
        );
        assert.equal(await lastQuiz(), null);
        assert.deepEqual(await kinds(teacher), []);
        assert.deepEqual(await kinds(stranger), []);

        as(learner);
        const { attemptId } = accepted(
          await client.POST(
            '/api/v1/assessment-administrations/{administrationId}/attempts',
            {
              params: { path: { administrationId } },
              body: {
                enrollmentId: classEnrollmentId,
                idempotencyKey: 'planned-work-attempt',
              },
            },
          ),
        );
        const { items } = accepted(
          await client.GET('/api/v1/assessment-attempts/{attemptId}/items', {
            params: { path: { attemptId } },
          }),
        );
        assert.deepEqual(
          items.map((item) => (item.prompt as { text: string }).text),
          quiz.questions.map((asked) => asked.prompt),
        );
        assert.doesNotMatch(
          JSON.stringify(items),
          /scoringKey|\b301\b|care plan|names one thing|Hazardous air starts/,
        );
        const answers = [
          '301',
          'orange',
          ['asthma', 'older'],
          'false',
          'Stay inside.',
        ];
        for (const [index, value] of answers.entries()) {
          accepted(
            await client.POST(
              '/api/v1/assessment-attempts/{attemptId}/items/{itemId}/responses',
              {
                params: {
                  path: { attemptId, itemId: items[index]!.itemId },
                },
                body: {
                  expectedRevision: 0,
                  response: { value },
                  idempotencyKey: `planned-work-answer-${index}`,
                },
              },
            ),
          );
        }
        assert.deepEqual(await kinds(learner), ['assessments/started']);
        assert.equal((await lastQuiz())?.administrationId, administrationId);
        as(learner);
        accepted(
          await client.POST('/api/v1/assessment-attempts/{attemptId}/submit', {
            params: { path: { attemptId } },
          }),
        );

        // Handed in: gone from the learner's list, waiting for the scorer.
        assert.deepEqual(await kinds(learner), []);
        assert.equal(await lastQuiz(), null);
        const [toScore, ...rest] = await quizWork(teacher);
        assert.deepEqual(rest, []);
        assert.deepEqual(
          [toScore?.kind, toScore?.recordId, toScore?.count],
          ['scoring', scoringAssignmentId, 1],
        );
        assert.equal(toScore?.personName, null);

        // The planned keys score everything but the written answer.
        as(teacher);
        const scoring = {
          headers,
          params: { path: { scoringAssignmentId } },
        };
        assert.deepEqual(
          accepted(
            await client.POST(
              '/api/v1/assessment-scoring-assignments/{scoringAssignmentId}/key-scores',
              scoring,
            ),
          ),
          { scored: 4, remaining: 1 },
        );
        const queue = accepted(
          await client.GET(
            '/api/v1/assessment-scoring-assignments/{scoringAssignmentId}/responses',
            scoring,
          ),
        ).items;
        const ordered = [...queue].sort(
          (a, b) => a.itemPosition - b.itemPosition,
        );
        assert.deepEqual(
          ordered.map(({ points }) =>
            points === null ? null : Number(points),
          ),
          [2, 2, 2, 0, null],
        );
        assert.deepEqual(ordered[4]?.scoringKey, {
          answer:
            'Stay indoors, close the windows, and follow their care plan.',
          criteria: quiz.questions[4]!.criteria,
        });
        const written = ordered[4].responseId;
        const giveScore = (points: string, expectedRevision: number) =>
          client.POST('/api/v1/assessment-responses/{responseId}/scores', {
            headers,
            params: { path: { responseId: written } },
            body: {
              scoringAssignmentId,
              expectedRevision,
              points,
              idempotencyKey: `planned-work-score-${points}`,
            },
          });
        const makeFinal = (expectedRevision: number, key: string) =>
          client.POST('/api/v1/assessment-attempts/{attemptId}/results', {
            headers,
            params: { path: { attemptId } },
            body: { expectedRevision, idempotencyKey: key },
          });
        const decide = async (
          resultId: string,
          decision: 'accepted' | 'returned',
          key: string,
        ) =>
          accepted(
            await client.POST('/api/v1/assessment-results/{resultId}/reviews', {
              headers,
              params: { path: { resultId } },
              body: {
                roleAssignmentId,
                decision,
                ...(decision === 'returned'
                  ? { reason: 'Read the last answer again.' }
                  : {}),
                idempotencyKey: key,
              },
            }),
          );
        const readClassResults = () =>
          client.GET('/api/v1/classes/{classId}/assessment-results', inClass);
        /** What a later visit reads: nothing is kept from the one before. */
        const listed = async () => {
          as(teacher);
          const [row, ...more] = accepted(await readClassResults()).items;
          assert.deepEqual(more, []);
          assert.ok(row);
          return row;
        };
        const add = async (
          row: { resultId: string; reviewId: string | null },
          expectedHead: number,
          key: string,
        ) =>
          client.POST('/api/v1/assessment-results/{resultId}/adopt', {
            headers,
            params: { path: { resultId: row.resultId } },
            body: {
              reviewId: row.reviewId ?? '',
              expectedHead,
              idempotencyKey: key,
            },
          });
        const release = async (revisionId: string) =>
          accepted(
            await client.POST('/api/v1/grade-revisions/{revisionId}/release', {
              headers,
              params: { path: { revisionId } },
            }),
          );
        const read = async () =>
          accepted(
            await client.GET(
              '/api/v1/assessment-scoring-assignments/{scoringAssignmentId}/responses',
              scoring,
            ),
          ).items[0]?.attemptResult;
        const learnerSees = async (points: number | null) =>
          assert.deepEqual(
            (await results(learner)).map((item) => Number(item.points)),
            points === null ? [] : [points],
          );

        assert.equal(await read(), null);
        accepted(await giveScore('1', 0));
        const first = accepted(await makeFinal(0, 'planned-work-result'));
        assert.deepEqual(await kinds(teacher), ['results/review']);
        await decide(first.resultId, 'accepted', 'planned-work-review');
        assert.deepEqual(await kinds(teacher), ['results/add']);
        // Scored and accepted is not released: the learner sees nothing yet.
        await learnerSees(null);

        // Only the class's teachers read its results.
        for (const other of [learner, stranger]) {
          as(other);
          assert.equal(
            (
              await client.GET('/api/v1/classes/{classId}/assessment-results', {
                params: { path: { classId } },
              })
            ).response.status,
            404,
          );
        }
        as({ credential: 'nobody' });
        assert.equal((await readClassResults()).response.status, 401);

        // Added in a later visit, once, however often it is asked.
        const waiting = await listed();
        assert.deepEqual(
          [waiting.step, waiting.revision, waiting.gradeRevision],
          ['add', 1, 0],
        );
        const added = accepted(await add(waiting, 0, 'planned-work-add'));
        for (const [head, key] of [
          [0, 'planned-work-add'],
          [0, 'planned-work-add-later'],
          [1, 'planned-work-add-again'],
        ] as const)
          assert.equal(
            accepted(await add(waiting, head, key)).revisionId,
            added.revisionId,
          );
        assert.deepEqual(await kinds(teacher), ['results/release']);
        const inGradebook = await listed();
        assert.deepEqual(
          [inGradebook.step, inGradebook.gradeRevisionId],
          ['release', added.revisionId],
        );
        await release(added.revisionId);
        assert.deepEqual(await kinds(teacher), []);
        await learnerSees(7);

        // Returned after its release, corrected, and round again.
        as(teacher);
        await decide(first.resultId, 'returned', 'planned-work-return');
        assert.deepEqual(await kinds(teacher), ['scoring/returned']);
        assert.equal((await listed()).step, 'returned');
        await learnerSees(7);
        as(teacher);
        const returned = await read();
        assert.deepEqual(
          [returned?.revision, returned?.step, returned?.returnReason],
          [1, 'returned', 'Read the last answer again.'],
        );
        accepted(await giveScore('2', 1));
        assert.equal((await read())?.scoresChanged, true);
        // Someone who read the attempt before its first result is refused.
        const stale = await makeFinal(0, 'planned-work-stale');
        assert.equal(stale.response.status, 409);
        const second = accepted(
          await makeFinal(returned?.revision ?? 0, 'planned-work-corrected'),
        );
        assert.deepEqual([second.revision, Number(second.points)], [2, 8]);
        assert.deepEqual(await kinds(teacher), ['results/review']);
        await learnerSees(7);
        as(teacher);
        await decide(second.resultId, 'accepted', 'planned-work-review-again');
        const corrected = await listed();
        assert.deepEqual(
          [corrected.step, corrected.revision, corrected.gradeRevision],
          ['add', 2, 1],
        );
        // Neither an old head nor an old result replaces what is there.
        assert.equal(
          (await add(corrected, 0, 'planned-work-old-head')).response.status,
          409,
        );
        const replaced = accepted(
          await add(corrected, 1, 'planned-work-add-corrected'),
        );
        assert.equal(replaced.revision, 2);
        assert.equal(
          (await add(waiting, 2, 'planned-work-old-result')).response.status,
          409,
        );
        await learnerSees(7);
        as(teacher);
        await release(replaced.revisionId);

        assert.deepEqual(await kinds(teacher), []);
        const [given, ...others] = await results(learner);
        assert.deepEqual(others, []);
        assert.deepEqual(
          [
            given?.attemptId,
            given?.purpose,
            Number(given?.points),
            Number(given?.maxPoints),
          ],
          [attemptId, 'assessed', 8, 10],
        );
        assert.deepEqual(
          given?.questions.map((asked) => [
            (asked.prompt as { text: string }).text,
            (asked.response as { value: unknown }).value,
            Number(asked.points),
            asked.explanation,
          ]),
          quiz.questions.map((asked, index) => [
            asked.prompt,
            answers[index],
            [2, 2, 2, 0, 2][index],
            asked.kind === 'numeric' ? EXPLANATION : null,
          ]),
        );
        // The explanation, and still neither key nor criteria.
        assert.doesNotMatch(
          JSON.stringify(given),
          /scoringKey|care plan|names one thing/,
        );
        // Results are the learner's own.
        for (const other of [teacher, stranger, founder]) {
          assert.deepEqual(await results(other), []);
        }
        const anonymous = await readResults({ credential: 'nobody' });
        assert.equal(anonymous.response.status, 401);
      });

      await context.test(
        'a class speaks the language of its course',
        async () => {
          as(learner);
          const { language } = accepted(
            await client.GET('/api/v1/classes/{classId}/curriculum', {
              params: { path: { classId } },
            }),
          );
          assert.equal(language, 'es');
        },
      );

      await context.test(
        'a practice quiz is released when it is final, or accepted where a review is asked for',
        async () => {
          as(teacher);
          const { assessmentVersionId } = accepted(await classWork())
            .assessments[0]!;
          for (const reviewed of [false, true]) {
            const key = `practice-${reviewed}`;
            as(teacher);
            const { administrationId } = accepted(
              await client.POST(
                '/api/v1/classes/{classId}/assessment-administrations',
                {
                  ...inClass,
                  body: {
                    assessmentVersionId,
                    opensAt: inDays(-1),
                    purpose: 'formative',
                    requiresAccessGrant: false,
                    requiresResultReview: reviewed,
                    idempotencyKey: key,
                  },
                },
              ),
            );
            const administration = {
              headers,
              params: { path: { administrationId } },
            };
            accepted(
              await client.POST(
                '/api/v1/assessment-administrations/{administrationId}/open',
                administration,
              ),
            );
            const { scoringAssignmentId } = accepted(
              await client.POST(
                '/api/v1/assessment-administrations/{administrationId}/scorers',
                {
                  ...administration,
                  body: {
                    scorerId: teacher.personId,
                    roleAssignmentId,
                    validFrom: inDays(-1),
                    idempotencyKey: `${key}-scorer`,
                  },
                },
              ),
            );
            as(learner);
            const { attemptId } = accepted(
              await client.POST(
                '/api/v1/assessment-administrations/{administrationId}/attempts',
                {
                  params: { path: { administrationId } },
                  body: {
                    enrollmentId: classEnrollmentId,
                    idempotencyKey: key,
                  },
                },
              ),
            );
            const attempt = { params: { path: { attemptId } } };
            const { items } = accepted(
              await client.GET(
                '/api/v1/assessment-attempts/{attemptId}/items',
                attempt,
              ),
            );
            for (const { itemId } of items) {
              accepted(
                await client.POST(
                  '/api/v1/assessment-attempts/{attemptId}/items/{itemId}/responses',
                  {
                    params: { path: { attemptId, itemId } },
                    body: {
                      expectedRevision: 0,
                      response: { value: '301' },
                      idempotencyKey: `${key}-${itemId}`,
                    },
                  },
                ),
              );
            }
            accepted(
              await client.POST(
                '/api/v1/assessment-attempts/{attemptId}/submit',
                attempt,
              ),
            );
            as(teacher);
            const scoring = {
              headers,
              params: { path: { scoringAssignmentId } },
            };
            accepted(
              await client.POST(
                '/api/v1/assessment-scoring-assignments/{scoringAssignmentId}/key-scores',
                scoring,
              ),
            );
            const unscored = accepted(
              await client.GET(
                '/api/v1/assessment-scoring-assignments/{scoringAssignmentId}/responses',
                scoring,
              ),
            ).items.filter((item) => item.points === null);
            for (const { responseId } of unscored) {
              accepted(
                await client.POST(
                  '/api/v1/assessment-responses/{responseId}/scores',
                  {
                    headers,
                    params: { path: { responseId } },
                    body: {
                      scoringAssignmentId,
                      expectedRevision: 0,
                      points: '0',
                      idempotencyKey: `${key}-${responseId}`,
                    },
                  },
                ),
              );
            }
            const seen = async () =>
              (await results(learner)).some(
                (item) =>
                  item.attemptId === attemptId && item.purpose === 'formative',
              );
            assert.equal(await seen(), false);
            as(teacher);
            const { resultId } = accepted(
              await client.POST(
                '/api/v1/assessment-attempts/{attemptId}/results',
                {
                  headers,
                  ...attempt,
                  body: { expectedRevision: 0, idempotencyKey: key },
                },
              ),
            );
            assert.equal(await seen(), !reviewed);
            for (const decision of ['returned', 'accepted'] as const) {
              as(teacher);
              accepted(
                await client.POST(
                  '/api/v1/assessment-results/{resultId}/reviews',
                  {
                    headers,
                    params: { path: { resultId } },
                    body: {
                      roleAssignmentId,
                      decision,
                      reason: 'Looked again.',
                      idempotencyKey: `${key}-${decision}`,
                    },
                  },
                ),
              );
              assert.equal(await seen(), decision === 'accepted');
            }
          }
        },
      );

      await context.test('the grade follows the planned weights', async () => {
        as(learner);
        const grade = accepted(
          await client.GET(
            '/api/v1/learners/{learnerId}/classes/{classId}/current-grade',
            { params: { path: { learnerId: learner.personId, classId } } },
          ),
        );
        // 8 of 10 at 40 percent, and 15 of 20 at 60 percent.
        assert.deepEqual(
          [Number(grade.percentage), grade.label],
          [77, 'Complete'],
        );
        assert.deepEqual(
          grade.breakdown?.categories.map(({ key, percentage }) => [
            key,
            Number(percentage),
          ]),
          [
            ['quizzes', 80],
            ['plan', 75],
          ],
        );
      });

      await context.test('a revision reuses an unchanged quiz', async () => {
        as(founder);
        const next = {
          ...plan,
          revision: 2,
          lessons: plan.lessons.map((lesson) => ({
            ...lesson,
            objectives: [...lesson.objectives, 'Tell one other person'],
          })),
        };
        const revised = accepted(
          await author.importPlan(await author.uploadJson(next)),
        );
        await author.release(revised.importId);
        assert.equal(banked(), '1 5 1');
        const changed = {
          ...next,
          revision: 3,
          lessons: next.lessons.map((lesson, index) =>
            index
              ? lesson
              : {
                  ...lesson,
                  assessments: [
                    {
                      ...quiz,
                      questions: quiz.questions.map((asked) =>
                        asked.kind === 'numeric'
                          ? { ...asked, points: 3 }
                          : asked,
                      ),
                    },
                  ],
                },
          ),
        };
        const changedFile = await author.uploadJson(changed);
        const mistaken = accepted(await author.importPlan(changedFile));
        assert.equal(banked('draft'), '1 1 1');
        // Discarding it takes back only what no other course plans.
        accepted(await author.discard(mistaken.importId));
        assert.equal(banked('draft'), '1 0 0');
        assert.equal(banked(), '1 5 1');
        const third = accepted(await author.importPlan(changedFile));
        await author.release(third.importId);
        assert.equal(banked('draft'), '1 0 0');
        assert.equal(coursesUnlikeTheirPlan(database), '');
        // One new question and one new quiz; classes keep the ones they have.
        assert.equal(banked(), '1 6 2');
      });
    } finally {
      store.stop();
      await api?.close();
    }
  },
);
