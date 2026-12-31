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
};
const hour = 60 * 60_000;
const fromNow = (ms: number) => new Date(Date.now() + ms).toISOString();

void test(
  'teachers see who falls behind, give extra days, follow up and reuse lesson plans',
  disposableRun,
  async () => {
    const mailbox = accountMailbox();
    const api = await startDisposableApi({
      database: 'becomuna_test_teaching_follow_up',
      app: mailbox.options,
    });
    try {
      const { client } = api;
      type Person = Awaited<ReturnType<typeof createAccount>>;
      type Result = { response: Response; data?: unknown; error?: unknown };
      const as = (person: { credential?: string | null }) =>
        api.credentials.replace(person.credential ?? '');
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
      const refused = (step: string, result: Result, status: number) =>
        assert.equal(
          result.response.status,
          status,
          `${step}: ${JSON.stringify(result.data ?? result.error)}`,
        );
      const person = (givenName: string) =>
        createAccount(api, mailbox, {
          email: `${givenName.toLowerCase()}@example.test`,
          purpose: 'personal',
          givenName,
          familyName: 'Rivers',
        });

      const dana = await person('Dana');
      const eli = await person('Eli');
      const tess = await person('Tess');
      const cole = await person('Cole');

      const administrator = async () => ({
        credential: (await api.signIn('staff-a')).credential ?? '',
      });
      await administrator();
      const { deploymentId } = await offerProgram(api, {
        operationId: harbor.operationId,
        title: 'Community leadership',
        key: 'leadership',
      });
      const open = async (title: string, key: string) =>
        (await openClass(api, { deploymentId, title, key })).classId;
      const leading = await open('Leading together', 'leading');
      const another = await open('Another class', 'another');
      await publishCurriculum(api, {
        ...harbor,
        key: 'leading-course',
        draft: {
          title: 'Leading together',
          code: 'LEAD',
          revision: 1,
          units: [
            {
              title: 'Unit one',
              lessons: [
                {
                  title: 'Listening',
                  activities: [{ title: 'Read this first', kind: 'reading' }],
                },
              ],
            },
          ],
        },
        adoptForClassId: leading,
      });
      as(dana);
      const danaHere = await joinClass(api, {
        classId: leading,
        personId: dana.personId,
        key: 'dana',
      });
      as(eli);
      const eliHere = await joinClass(api, {
        classId: leading,
        personId: eli.personId,
        key: 'eli',
      });
      const appoint = async (teacher: Person, classId: string) =>
        appointTeacher(api, {
          ...harbor,
          classId,
          administrator: await administrator(),
          teacher: {
            credential: teacher.credential ?? '',
            personId: teacher.personId,
          },
        });
      await appoint(tess, leading);
      await appoint(cole, another);

      const inClass = { params: { path: { classId: leading } } };
      const publish = async (title: string, dueAt: string) => {
        as(tess);
        const key = title.toLowerCase().replaceAll(' ', '-');
        const draft = ok(
          title,
          await client.POST('/api/v1/classes/{classId}/assignments', {
            ...inClass,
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
              idempotencyKey: `${key}-publish`,
            },
          }),
        );
        return draft.assignmentId;
      };
      const progressOf = async (classEnrollmentId: string) => {
        as(tess);
        const row = ok(
          'progress',
          await client.GET('/api/v1/classes/{classId}/learner-progress', {
            ...inClass,
          }),
        ).items.find((item) => item.classEnrollmentId === classEnrollmentId);
        assert.ok(row);
        return row;
      };

      // -- Extra days --------------------------------------------------------
      const setAdjustment = (
        classEnrollmentId: string,
        expectedRevision: number,
        extraDays: number,
        adjustments: ('breaks' | 'read_aloud')[] = [],
      ) =>
        client.PUT(
          '/api/v1/classes/{classId}/learners/{classEnrollmentId}/adjustments',
          {
            params: { path: { classId: leading, classEnrollmentId } },
            body: { expectedRevision, extraDays, adjustments },
          },
        );
      const openDue = fromNow(48 * hour);
      const openWork = await publish('Community map', openDue);
      as(tess);
      const first = await setAdjustment(danaHere.classEnrollmentId, 0, 3, [
        'read_aloud',
        'breaks',
      ]);
      assert.equal(ok('adjustment', first).revision, 1);
      // The same request again changes nothing; one from an old page is refused.
      const repeated = await setAdjustment(danaHere.classEnrollmentId, 0, 3, [
        'breaks',
        'read_aloud',
      ]);
      assert.equal(ok('adjustment again', repeated).revision, 1);
      refused(
        'stale adjustment',
        await setAdjustment(danaHere.classEnrollmentId, 0, 5),
        409,
      );

      const lateAt = Date.now() + 4_000;
      const late = await publish('Air journal', new Date(lateAt).toISOString());
      await setTimeout(lateAt + 200 - Date.now());

      // Dana has until three days after each date; for Eli the journal is late.
      const danaNow = await progressOf(danaHere.classEnrollmentId);
      assert.deepEqual(
        danaNow.openWork.map((item) => [item.assignmentId, item.need]),
        [
          [late, 'due'],
          [openWork, 'due'],
        ],
      );
      assert.equal(danaNow.overdueCount, 0);
      const days = (from: number, to: string | null | undefined) =>
        Math.round((Date.parse(to ?? '') - from) / (24 * hour));
      assert.equal(days(lateAt, danaNow.openWork[0]?.dueAt), 3);
      assert.equal(
        days(Date.parse(openDue), danaNow.openWork[1]?.dueAt),
        3,
        'work that was open already',
      );
      assert.deepEqual(danaNow.adjustments, ['breaks', 'read_aloud']);
      assert.equal(danaNow.extraDays, 3);
      // Lessons finished and the grade need access Tess was not given.
      assert.equal(danaNow.activityCount, null);
      assert.equal(danaNow.gradePercentage, null);
      const eliNow = await progressOf(eliHere.classEnrollmentId);
      assert.deepEqual(
        eliNow.openWork.map((item) => [item.assignmentId, item.need]),
        [
          [late, 'missing'],
          [openWork, 'due'],
        ],
      );
      assert.equal(eliNow.overdueCount, 1);
      assert.equal(eliNow.extraDays, 0);

      // Dana reads the same in My Learning and hands the journal in; Eli cannot.
      const submit = (person_: Person, assignmentId: string) => {
        as(person_);
        return client.POST('/api/v1/assignments/{assignmentId}/submissions', {
          params: { path: { assignmentId } },
          body: { response: { text: 'My week.' }, idempotencyKey: 'journal-1' },
        });
      };
      as(dana);
      const own = ok('my learning', await client.GET('/api/v1/me/learning'));
      assert.deepEqual(
        own.work.map((item) => [item.id, item.need, item.overdue]),
        [
          [late, 'due', false],
          [openWork, 'due', false],
        ],
      );
      ok('hand in with extra days', await submit(dana, late), 201);
      refused('hand in late', await submit(eli, late), 404);
      const handedIn = await progressOf(danaHere.classEnrollmentId);
      assert.equal(handedIn.toMarkCount, 1);
      assert.deepEqual(
        handedIn.openWork.map((item) => item.assignmentId),
        [openWork],
      );
      assert.ok(handedIn.lastActiveAt);

      // A later due date takes the extra days along.
      const movedDue = fromNow(10 * 24 * hour);
      as(tess);
      ok(
        'move the date',
        await client.PUT(
          '/api/v1/classes/{classId}/assignments/{assignmentId}/correction',
          {
            params: { path: { classId: leading, assignmentId: openWork } },
            body: {
              expectedRevision: 1,
              title: 'Community map',
              instructions: 'Write a paragraph.',
              dueAt: movedDue,
              maxPoints: '10',
              forEveryone: true,
              idempotencyKey: 'map-moved',
            },
          },
        ),
      );
      assert.equal(
        days(
          Date.parse(movedDue),
          (await progressOf(danaHere.classEnrollmentId)).openWork[0]?.dueAt,
        ),
        3,
      );

      // -- Following up ------------------------------------------------------
      const followUps =
        '/api/v1/classes/{classId}/learners/{classEnrollmentId}/follow-ups' as const;
      const eliPath = {
        params: {
          path: {
            classId: leading,
            classEnrollmentId: eliHere.classEnrollmentId,
          },
        },
      };
      const day = (offset: number) => fromNow(offset * 24 * hour).slice(0, 10);
      const note = (key: string, text: string, checkOn?: string) =>
        client.POST(followUps, {
          ...eliPath,
          body: {
            kind: 'message',
            note: text,
            ...(checkOn ? { checkOn } : {}),
            idempotencyKey: key,
          },
        });
      const asked = ok(
        'follow up',
        await note('follow-eli-1', 'Asked about the journal.', day(3)),
      );
      assert.deepEqual(
        ok(
          'again',
          await note('follow-eli-1', 'Asked about the journal.', day(3)),
        ),
        asked,
      );
      refused(
        'same key, other words',
        await note('follow-eli-1', 'Something else.', day(3)),
        409,
      );
      refused(
        'a day gone by',
        await note('follow-eli-2', 'Too late.', day(-3)),
        422,
      );
      const waiting = await progressOf(eliHere.classEnrollmentId);
      assert.equal(waiting.checkOn, day(3));
      assert.equal(waiting.checkDue, false);
      ok(
        'second note',
        await note('follow-eli-3', 'Eli hands it in on Friday.'),
      );
      assert.equal(
        (await progressOf(eliHere.classEnrollmentId)).checkOn,
        null,
        'a new note settles the earlier day',
      );
      const history = ok('history', await client.GET(followUps, eliPath)).items;
      assert.deepEqual(
        history.map((item) => [item.note, item.authorName, !!item.closedAt]),
        [
          ['Eli hands it in on Friday.', 'Tess Rivers', false],
          ['Asked about the journal.', 'Tess Rivers', true],
        ],
      );

      // -- Lesson plans ------------------------------------------------------
      const plans = '/api/v1/classes/{classId}/lesson-plans' as const;
      const plan =
        '/api/v1/classes/{classId}/lesson-plans/{lessonPlanId}' as const;
      const text = {
        title: 'Listening circle',
        minutes: 60,
        goals: 'Hear each other.',
        steps: 'Welcome\nPairs\nCircle',
        materials: 'Chairs',
        support: 'Give the questions in writing.',
        stretch: 'Lead a circle.',
        shared: false,
      };
      const written = ok(
        'write a plan',
        await client.POST(plans, {
          ...inClass,
          body: { ...text, idempotencyKey: 'follow-plan-1' },
        }),
      );
      assert.equal(written.revision, 1);
      const elsewhere = { params: { path: { classId: another } } };
      const colleagueSees = async () => {
        as(cole);
        return ok('colleague', await client.GET(plans, elsewhere)).items.map(
          (item) => [item.title, item.mine, item.authorName, item.support],
        );
      };
      assert.deepEqual(await colleagueSees(), []);
      const planPath = (classId: string) => ({
        params: { path: { classId, lessonPlanId: written.lessonPlanId } },
      });
      as(tess);
      const change = (expectedRevision: number, classId = leading) =>
        client.PUT(plan, {
          ...planPath(classId),
          body: { ...text, shared: true, expectedRevision },
        });
      assert.equal(ok('share it', await change(1)).revision, 2);
      refused(
        'stale plan',
        await client.PUT(plan, {
          ...planPath(leading),
          body: { ...text, title: 'Older words', expectedRevision: 1 },
        }),
        409,
      );
      assert.deepEqual(await colleagueSees(), [
        ['Listening circle', false, 'Tess Rivers', text.support],
      ]);
      refused('change a colleague’s plan', await change(2, another), 404);
      refused(
        'remove a colleague’s plan',
        await client.DELETE(plan, planPath(another)),
        404,
      );

      // -- Sessions use a plan and keep it -----------------------------------
      await administrator();
      const meeting = ok(
        'a class that meets',
        await client.POST('/api/v1/classes', {
          body: {
            deploymentId,
            title: 'Community circle',
            deliveryMode: 'onsite',
            sessionCount: 2,
            startsAt: fromNow(48 * hour),
            endsAt: fromNow(20 * 24 * hour),
            idempotencyKey: 'circle-class',
          },
        }),
      ).classId;
      ok(
        'Tess teaches it',
        await client.POST('/api/v1/classes/{classId}/staff-assignments', {
          params: { path: { classId: meeting } },
          body: {
            personId: tess.personId,
            assignmentId: randomUUID(),
            role: 'teacher',
            validFrom: fromNow(-hour),
          },
        }),
      );
      as(tess);
      const sessions = async () =>
        ok(
          'session plans',
          await client.GET('/api/v1/classes/{classId}/session-plans', {
            params: { path: { classId: meeting } },
          }),
        ).items;
      const [session, untouched] = await sessions();
      assert.ok(session && untouched);
      assert.equal(session.timezone, 'America/Los_Angeles');
      const use = (
        occurrenceId: string,
        body: { lessonPlanId?: string | null; reflection?: string },
        classId = meeting,
      ) =>
        client.PUT(
          '/api/v1/classes/{classId}/sessions/{occurrenceId}/lesson-plan',
          { params: { path: { classId, occurrenceId } }, body },
        );
      ok(
        'use the plan',
        await use(session.occurrenceId, { lessonPlanId: written.lessonPlanId }),
      );
      ok(
        'how it went',
        await use(session.occurrenceId, { reflection: 'Pairs took longer.' }),
      );
      ok('take it out', await client.DELETE(plan, planPath(leading)));
      const after = (await sessions()).find(
        (item) => item.occurrenceId === session.occurrenceId,
      );
      assert.equal(after?.lessonPlanId, written.lessonPlanId);
      assert.equal(after.reflection, 'Pairs took longer.');
      const kept = ok(
        'plans of the class that used it',
        await client.GET(plans, { params: { path: { classId: meeting } } }),
      ).items;
      assert.deepEqual(
        kept.map((item) => [item.title, item.removed, item.sessionCount]),
        [['Listening circle', true, 1]],
      );
      assert.deepEqual(
        ok('library', await client.GET(plans, inClass)).items,
        [],
      );
      refused(
        'use a plan taken out',
        await use(untouched.occurrenceId, {
          lessonPlanId: written.lessonPlanId,
        }),
        404,
      );
      refused(
        'a session of another class',
        await use(session.occurrenceId, { reflection: 'No.' }, leading),
        404,
      );

      // -- Nobody else -------------------------------------------------------
      const progress = () =>
        client.GET('/api/v1/classes/{classId}/learner-progress', inClass);
      const everything = async (who: string, status: number) => {
        refused(`${who}: progress`, await progress(), status);
        refused(`${who}: notes`, await client.GET(followUps, eliPath), status);
        refused(`${who}: note`, await note('refused-1', 'No.'), status);
        refused(
          `${who}: adjustment`,
          await setAdjustment(eliHere.classEnrollmentId, 0, 9),
          status,
        );
        refused(`${who}: plans`, await client.GET(plans, inClass), status);
        refused(
          `${who}: write a plan`,
          await client.POST(plans, {
            ...inClass,
            body: { ...text, idempotencyKey: 'refused-1' },
          }),
          status,
        );
        refused(`${who}: change a plan`, await change(2), status);
        refused(
          `${who}: remove a plan`,
          await client.DELETE(plan, planPath(leading)),
          status,
        );
        refused(
          `${who}: session plans`,
          await client.GET('/api/v1/classes/{classId}/session-plans', {
            params: { path: { classId: meeting } },
          }),
          status,
        );
        refused(
          `${who}: choose a plan`,
          await use(session.occurrenceId, { reflection: 'No.' }),
          status,
        );
      };
      as(eli);
      await everything('the learner', 404);
      as(cole);
      await everything('a teacher of another class', 404);
      // A learner of another class is not reached through one's own.
      as(cole);
      refused(
        'through another class',
        await client.POST(followUps, {
          params: {
            path: {
              classId: another,
              classEnrollmentId: eliHere.classEnrollmentId,
            },
          },
          body: { kind: 'note', note: 'No.', idempotencyKey: 'follow-cole-1' },
        }),
        404,
      );
      api.credentials.replace('');
      await everything('nobody signed in', 401);
    } finally {
      await api.close();
    }
  },
);
