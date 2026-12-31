import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { setTimeout } from 'node:timers/promises';
import {
  accountMailbox,
  appointTeacher,
  createAccount,
  joinClass,
  offerProgram,
  openClass,
  publishCurriculum,
} from './support/builders.js';
import { disposableRun, startDisposableApi } from './support/disposable-api.js';

const harbor = {
  organizationId: 'f1000000-0000-4000-8000-000000000001',
  operationId: 'f1000000-0000-4000-8000-000000000006',
  administrator: 'staff-a',
};
const fields = {
  organizationId: 'f1000000-0000-4000-8000-000000000002',
  operationId: 'f1000000-0000-4000-8000-000000000007',
  administrator: 'teacher-b',
};
type School = typeof harbor;

const hour = 60 * 60_000;
const fromNow = (ms: number) => new Date(Date.now() + ms).toISOString();

void test(
  'one read tells a learner what is next, late and finished at every school, and where to go on',
  disposableRun,
  async () => {
    const mailbox = accountMailbox();
    const api = await startDisposableApi({
      database: 'becomuna_test_my_learning',
      app: mailbox.options,
    });
    try {
      const { client } = api;
      type Person = Awaited<ReturnType<typeof createAccount>>;
      const as = (person: { credential?: string | null }) =>
        api.credentials.replace(person.credential ?? '');
      const person = (givenName: string) =>
        createAccount(api, mailbox, {
          email: `${givenName.toLowerCase()}@example.test`,
          purpose: 'personal',
          givenName,
          familyName: 'Rivers',
        });
      const ok = <T>(
        step: string,
        result: { response: Response; data?: T; error?: unknown },
        status = 200,
      ): T => {
        assert.equal(
          result.response.status,
          status,
          `${step}: ${JSON.stringify(result.error)}`,
        );
        return result.data as T;
      };
      const learning = async (learner: Person) => {
        as(learner);
        return ok('my learning', await client.GET('/api/v1/me/learning'));
      };

      const dana = await person('Dana');
      const eli = await person('Eli');
      const teacher = await person('Tess');

      // Nothing yet.
      const empty = await learning(dana);
      assert.deepEqual(empty, {
        totals: {
          classes: 0,
          active: 0,
          completed: 0,
          overdue: 0,
          work: 0,
          sessions: 0,
          awards: 0,
          confirmedMinutes: 0,
        },
        classes: [],
        work: [],
        sessions: [],
        awards: [],
      });

      // -- Two schools set up their classes ----------------------------------
      const lessons = (prefix: string) => [
        {
          title: `${prefix} one`,
          activities: [
            { title: 'Read this first', kind: 'reading' },
            { title: 'Watch the lesson', kind: 'video' },
          ],
        },
        {
          title: `${prefix} two`,
          activities: [{ title: 'Practice', kind: 'practice' }],
        },
      ];
      const teach = async (school: School, key: string, title: string) => {
        const administrator = await api.signIn(school.administrator);
        const { deploymentId } = await offerProgram(api, {
          operationId: school.operationId,
          title: `${title} program`,
          key,
        });
        const { classId } = await openClass(api, { deploymentId, title, key });
        await publishCurriculum(api, {
          organizationId: school.organizationId,
          operationId: school.operationId,
          key: `${key}-course`,
          draft: {
            title,
            code: key.toUpperCase(),
            revision: 1,
            units: [{ title: 'Unit one', lessons: lessons(title) }],
          },
          adoptForClassId: classId,
        });
        return { classId, deploymentId, administrator };
      };
      const air = await teach(harbor, 'air-health', 'Air health');
      const ready = await teach(fields, 'be-ready', 'Be ready');

      // A class that meets in person and has not started.
      await api.signIn('staff-a');
      const later = ok(
        'a class that meets',
        await client.POST('/api/v1/classes', {
          body: {
            deploymentId: air.deploymentId,
            title: 'Community circle',
            deliveryMode: 'onsite',
            sessionCount: 12,
            startsAt: fromNow(48 * hour),
            endsAt: fromNow(20 * 24 * hour),
            idempotencyKey: 'circle-class',
          },
        }),
      ).classId;
      ok(
        'circle registration',
        await client.POST('/api/v1/classes/{classId}/registration', {
          params: { path: { classId: later } },
          body: {
            open: true,
            audience: 'open',
            idempotencyKey: 'circle-registration',
          },
        }),
      );

      // -- Dana joins all three, Eli one -------------------------------------
      as(dana);
      const join = (classId: string, learner: Person, key: string) =>
        joinClass(api, { classId, personId: learner.personId, key });
      const placement = await join(air.classId, dana, 'dana-air');
      await join(ready.classId, dana, 'dana-ready');
      await join(later, dana, 'dana-circle');
      as(eli);
      const other = await join(air.classId, eli, 'eli-air');

      const before = await learning(dana);
      assert.equal(before.totals.classes, 3);
      assert.equal(before.totals.active, 3);
      assert.deepEqual(
        new Set(before.classes.map((item) => item.organizationName)),
        new Set(['Harbor Learning Center', 'Open Fields School']),
      );
      const inClass = (
        summary: typeof before,
        classId: string,
      ): (typeof before)['classes'][number] => {
        const found = summary.classes.find((item) => item.classId === classId);
        assert.ok(found);
        return found;
      };
      // Not started: the first activity is next, and nothing was opened.
      const fresh = inClass(before, ready.classId);
      assert.equal(fresh.nextActivity?.title, 'Read this first');
      assert.equal(fresh.nextActivity.lessonTitle, 'Be ready one');
      assert.equal(fresh.lastActivity, null);
      assert.equal(fresh.activityCount, 3);
      // The sessions come soonest first, and the total counts all of them.
      assert.equal(before.totals.sessions, 12);
      assert.equal(before.sessions.length, 10);
      assert.deepEqual(
        before.sessions.map((item) => item.startsAt),
        before.sessions.map((item) => item.startsAt).sort(),
      );
      assert.equal(before.sessions[0]?.timezone, 'America/Los_Angeles');
      assert.equal(
        inClass(before, later).nextSession?.startsAt,
        before.sessions[0].startsAt,
      );

      // -- Assignments: one late, one due, one without a date ----------------
      await appointTeacher(api, {
        ...harbor,
        classId: air.classId,
        administrator: {
          credential: (await api.signIn('staff-a')).credential ?? '',
        },
        teacher: { credential: teacher.credential ?? '', ...teacher },
      });
      const assign = async (title: string, dueAt: string | null) => {
        as(teacher);
        const key = title.toLowerCase().replaceAll(' ', '-');
        const draft = ok(
          title,
          await client.POST('/api/v1/classes/{classId}/assignments', {
            params: { path: { classId: air.classId } },
            body: {
              title,
              instructions: 'Write a paragraph.',
              dueAt,
              idempotencyKey: `${key}-create`,
            },
          }),
          201,
        );
        ok(
          `publish ${title}`,
          await client.POST('/api/v1/assignments/{assignmentId}/publish', {
            params: { path: { assignmentId: draft.assignmentId } },
            body: {
              revisionId: draft.revisionId,
              maxPoints: '10',
              recipientEnrollmentIds: [placement.classEnrollmentId],
              idempotencyKey: `${key}-publish`,
            },
          }),
        );
        return draft.assignmentId;
      };
      const undated = await assign('Neighborhood map', null);
      const due = await assign('Smoke plan', fromNow(72 * hour));
      const lateDue = Date.now() + 3_000;
      const late = await assign('Air journal', new Date(lateDue).toISOString());
      await setTimeout(lateDue + 100 - Date.now());
      const working = await learning(dana);
      assert.deepEqual(
        working.work.map((item) => [item.id, item.need, item.overdue]),
        [
          [late, 'missing', true],
          [due, 'due', false],
          [undated, 'due', false],
        ],
      );
      assert.equal(working.totals.overdue, 1);
      // My Work asks for the same two dated ones.
      const today = new Date().toISOString().slice(0, 10);
      const queue = ok(
        'my work',
        await client.GET('/api/v1/me/work-items', {
          params: {
            query: {
              today,
              startsAt: `${today}T00:00:00.000Z`,
              endsAt: new Date(
                Date.parse(`${today}T00:00:00Z`) + 24 * hour,
              ).toISOString(),
            },
          },
        }),
      );
      assert.deepEqual(
        queue.items
          .filter((item) => item.kind === 'assignments')
          .map((item) => [item.recordId, item.state]),
        [
          [late, 'missing'],
          [due, 'due'],
        ],
      );

      // -- Opening something is remembered, for its owner only ----------------
      const open = (
        classId: string,
        kind: 'activity' | 'assignment',
        id: string,
      ) =>
        client.PUT('/api/v1/classes/{classId}/learning-position', {
          params: { path: { classId } },
          body: { kind, id },
        });
      const activities = ok(
        'activities',
        await client.GET('/api/v1/classes/{classId}/curriculum/activities', {
          params: { path: { classId: air.classId } },
        }),
      ).items;
      const [first, second, third] = activities.map((item) => item.activityId);
      assert.ok(first && second && third);
      ok('open the second', await open(air.classId, 'activity', second));
      ok('open the late one', await open(air.classId, 'assignment', late));
      let mine = inClass(await learning(dana), air.classId);
      assert.equal(mine.nextActivity?.activityId, second);
      assert.equal(mine.lastActivity?.activityId, second);
      assert.equal(mine.lastAssignment?.assignmentId, late);
      assert.equal(mine.lastAssignment.open, true);
      assert.ok(mine.lastAssignment.at > mine.lastActivity.at);

      // Finishing it moves them to the one after, and then back to the first.
      const study = ok(
        'study',
        await client.POST(
          '/api/v1/class-enrollments/{enrollmentId}/study-sessions',
          {
            params: { path: { enrollmentId: placement.classEnrollmentId } },
            body: { clientId: randomUUID(), idempotencyKey: 'dana-study' },
          },
        ),
        201,
      ).studyId;
      const finish = async (activityId: string) => {
        ok(
          'activity event',
          await client.POST('/api/v1/study-sessions/{studyId}/activities', {
            params: { path: { studyId: study } },
            body: {
              activityId,
              eventKey: `done-${activityId}`,
              kind: 'completed',
              occurredAt: new Date().toISOString(),
              payload: {},
            },
          }),
          201,
        );
        ok(
          'activity completion',
          await client.POST(
            '/api/v1/study-sessions/{studyId}/activities/{activityId}/completion',
            {
              params: { path: { studyId: study, activityId } },
              body: { idempotencyKey: `finish-${activityId}` },
            },
          ),
          201,
        );
      };
      await finish(second);
      mine = inClass(await learning(dana), air.classId);
      assert.equal(mine.nextActivity?.activityId, third);
      assert.equal(mine.completedActivityCount, 1);
      await finish(third);
      mine = inClass(await learning(dana), air.classId);
      assert.equal(mine.nextActivity?.activityId, first);
      await finish(first);
      mine = inClass(await learning(dana), air.classId);
      assert.equal(mine.nextActivity, null);
      assert.equal(mine.completedActivityCount, 3);

      // Someone else's work, another class's lesson and no class are refused.
      const eliSees = await learning(eli);
      assert.equal(eliSees.totals.work, 0);
      assert.equal(eliSees.classes[0]?.lastActivity, null);
      assert.equal(
        eliSees.classes[0].classEnrollmentId,
        other.classEnrollmentId,
      );
      const refusals = [
        ['an assignment that is not theirs', air.classId, 'assignment', late],
        [
          'a lesson of a class they are not in',
          ready.classId,
          'activity',
          first,
        ],
        ['an activity of another class', air.classId, 'activity', randomUUID()],
      ] as const;
      for (const [step, classId, kind, id] of refusals)
        assert.equal(
          (await open(classId, kind, id)).response.status,
          404,
          step,
        );
      as(teacher);
      assert.equal(
        (await open(air.classId, 'activity', first)).response.status,
        404,
        'a teacher has no place in the class',
      );
      assert.equal((await learning(teacher)).totals.classes, 0);
      api.credentials.replace('');
      assert.equal(
        (await client.GET('/api/v1/me/learning')).response.status,
        401,
      );
      assert.equal(
        (await open(air.classId, 'activity', first)).response.status,
        401,
      );

      // -- One request, whatever the number of classes ------------------------
      as(dana);
      let requests = 0;
      const counted = {
        onRequest({ request }: { request: Request }) {
          requests += 1;
          return request;
        },
      };
      client.use(counted);
      const started = performance.now();
      ok('counted read', await client.GET('/api/v1/me/learning'));
      const took = Math.round(performance.now() - started);
      client.eject(counted);
      assert.equal(requests, 1);
      console.log(`my learning: ${requests} request, 3 classes, ${took} ms`);

      // -- Leaving a school keeps the history ---------------------------------
      await api.signIn('teacher-b');
      const enrollmentId = inClass(before, ready.classId).enrollmentId;
      ok(
        'exit',
        await client.POST('/api/v1/enrollments/{enrollmentId}/exit', {
          params: { path: { enrollmentId } },
          body: {
            kind: 'withdrawn',
            reason: 'Moved away.',
            destination: null,
            idempotencyKey: 'dana-leaves-fields',
          },
        }),
      );
      const after = await learning(dana);
      const left = inClass(after, ready.classId);
      assert.equal(left.state, 'withdrawn');
      assert.equal(left.nextActivity, null);
      assert.equal(after.totals.active, 2);
      assert.equal(after.classes.at(-1)?.classId, ready.classId);
      await api.signIn('staff-a');
      ok(
        'last exit',
        await client.POST('/api/v1/enrollments/{enrollmentId}/exit', {
          params: { path: { enrollmentId: mine.enrollmentId } },
          body: {
            kind: 'withdrawn',
            reason: 'Moved away.',
            destination: null,
            idempotencyKey: 'dana-leaves-harbor',
          },
        }),
      );
      as(dana);
      const session = ok(
        'session',
        await client.GET('/api/v1/auth/sessions/current'),
      );
      assert.ok(session.workspace.capabilities.includes('read_learner'));
      const gone = await learning(dana);
      assert.equal(gone.totals.active, 0);
      assert.equal(gone.totals.classes, 3);
      assert.equal(gone.totals.work, 0);
      assert.equal(gone.totals.sessions, 0);
    } finally {
      await api.close();
    }
  },
);
