import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import {
  accountMailbox,
  contextHeaders,
  createAccount,
  offerProgram,
} from './support/builders.js';
import { disposableRun, startDisposableApi } from './support/disposable-api.js';

const ORGANIZATION = 'f1000000-0000-4000-8000-000000000001';
const OPERATION = 'f1000000-0000-4000-8000-000000000006';
const HALL = 'f1000000-0000-4000-8000-000000000004';
const OTHER_SITE = 'f1000000-0000-4000-8000-000000000005';

void test(
  'staff change where a program runs and the seats of a grade, a family follows what is left and asks for corrections, and authors write lessons',
  disposableRun,
  async () => {
    const mailbox = accountMailbox();
    const api = await startDisposableApi({
      database: 'becomuna_test_program_sites_and_requests',
      app: mailbox.options,
    });
    try {
      const { client, signIn } = api;
      const { read } = api.database;
      const as = (session: { credential?: string | null }) =>
        api.credentials.replace(session.credential ?? '');
      const account = (email: string) =>
        createAccount(api, mailbox, {
          email,
          purpose: 'family',
          givenName: 'Grace',
          familyName: 'Hopper',
        });
      const family = await account('family@example.test');
      const stranger = await account('stranger@example.test');

      // Where the program runs. The organization opens a second site.
      const annex = randomUUID();
      api.database.admin(
        `INSERT INTO sites(id,name,kind,timezone,status,owner_id) VALUES('${annex}','Annex','physical','America/Los_Angeles','active','${ORGANIZATION}');
         INSERT INTO operation_sites(id,operation_id,site_id,valid_from) VALUES(gen_random_uuid(),'${OPERATION}','${annex}',now()-interval '1 day');`,
      );
      await signIn('staff-a');
      const { deploymentId } = await offerProgram(api, {
        operationId: OPERATION,
        title: 'Grade 4',
        key: 'grade-four',
        siteIds: [HALL],
      });
      const program = { params: { path: { deploymentId } } };
      const readSites = () =>
        client.GET('/api/v1/deployments/{deploymentId}/sites', program);
      const setSites = (siteIds: string[]) =>
        client.PUT('/api/v1/deployments/{deploymentId}/sites', {
          ...program,
          body: { siteIds },
        });
      const delivering = async () =>
        (await readSites()).data?.items
          .filter((site) => site.delivers)
          .map((site) => site.name);
      assert.deepEqual(await delivering(), ['Harbor Hall']);
      const both = await setSites([HALL, annex]);
      assert.equal(both.response.status, 200, JSON.stringify(both.error));
      assert.deepEqual(await delivering(), ['Annex', 'Harbor Hall']);
      assert.equal((await setSites([HALL, OTHER_SITE])).response.status, 422);
      for (const other of [() => as(family), () => signIn('outsider')]) {
        await other();
        assert.equal((await readSites()).response.status, 404);
        assert.equal((await setSites([annex])).response.status, 404);
      }
      // A class that meets at the hall keeps the hall on the list.
      await signIn('staff-a');
      const eventId = randomUUID();
      const spaceId = randomUUID();
      const calendarId = randomUUID();
      const classId = randomUUID();
      api.database.admin(
        `SET session_replication_role=replica;
         INSERT INTO calendars(id,operation_id,name,timezone) VALUES('${calendarId}','${OPERATION}','Site check','UTC');
         INSERT INTO spaces(id,site_id,name,kind,status) VALUES('${spaceId}','${HALL}','Room 1','classroom','active');
         INSERT INTO calendar_events(id,calendar_id,title,kind,starts_at,ends_at,state)
           VALUES('${eventId}','${calendarId}','Mathematics','instruction',now()+interval '1 day',now()+interval '25 hours','scheduled');
         INSERT INTO classes(id,deployment_id,title,delivery_mode,state,starts_at,ends_at)
           VALUES('${classId}','${deploymentId}','Mathematics','onsite','active',now(),now()+interval '30 days');
         INSERT INTO class_sessions(id,class_id,delivery_mode,event_id,state) VALUES(gen_random_uuid(),'${classId}','onsite','${eventId}','scheduled');
         INSERT INTO resource_reservations(id,event_id,space_id,starts_at,ends_at,state)
           VALUES(gen_random_uuid(),'${eventId}','${spaceId}',now()+interval '1 day',now()+interval '25 hours','confirmed');`,
      );
      assert.deepEqual(
        (await readSites()).data?.items
          .filter((site) => site.inUse)
          .map((site) => site.name),
        ['Harbor Hall'],
      );
      const leftOut = await setSites([annex]);
      assert.equal(leftOut.response.status, 422);
      assert.match(JSON.stringify(leftOut.error), /site you left out/);
      api.database.admin(
        `UPDATE class_sessions SET state='cancelled' WHERE event_id='${eventId}'`,
      );
      assert.equal((await setSites([annex])).response.status, 200);
      assert.deepEqual(await delivering(), ['Annex']);

      // Seats by grade.
      const readLevels = () =>
        client.GET(
          '/api/v1/deployments/{deploymentId}/admission-levels',
          program,
        );
      const setLevels = (items: { level: string; seats: number }[]) =>
        client.PUT('/api/v1/deployments/{deploymentId}/admission-levels', {
          ...program,
          body: { items },
        });
      assert.deepEqual((await readLevels()).data?.items, []);
      assert.equal(
        (
          await setLevels([
            { level: 'Grade 4', seats: 1 },
            { level: 'grade 4 ', seats: 2 },
          ])
        ).response.status,
        422,
      );
      const limited = await setLevels([
        { level: 'Grade 4', seats: 1 },
        { level: 'Grade 5', seats: 3 },
      ]);
      assert.equal(limited.response.status, 200, JSON.stringify(limited.error));
      for (const other of [() => as(family), () => signIn('outsider')]) {
        await other();
        assert.equal((await readLevels()).response.status, 404);
        assert.equal((await setLevels([])).response.status, 404);
      }

      // Two families apply for the one seat in Grade 4.
      const birth = new Date();
      birth.setUTCFullYear(birth.getUTCFullYear() - 9);
      const apply = async (session: typeof family, givenName: string) => {
        as(session);
        const child = await client.PUT('/api/v1/me/children/{declarationId}', {
          params: { path: { declarationId: randomUUID() } },
          body: {
            givenName,
            familyName: 'Hopper',
            birthDate: birth.toISOString().slice(0, 10),
            relationship: 'parent',
          },
        });
        const personId = child.data?.personId ?? '';
        const draft = await client.POST('/api/v1/application-drafts', {
          body: {
            deploymentId,
            personId,
            idempotencyKey: `${givenName}-application`,
          },
        });
        return { personId, applicationId: draft.data?.applicationId ?? '' };
      };
      const checklist = (applicationId: string) =>
        client.GET('/api/v1/applications/{applicationId}/checklist', {
          params: { path: { applicationId } },
        });
      const statusOf = async (applicationId: string) =>
        Object.fromEntries(
          (await checklist(applicationId)).data?.items.map((line) => [
            line.item,
            line.status,
          ]) ?? [],
        );
      const complete = async (applicationId: string) => {
        const saved = await client.PUT(
          '/api/v1/applications/{applicationId}/details',
          {
            params: { path: { applicationId } },
            body: {
              expectedRevision: 0,
              yearLevel: 'Grade 4',
              previousSchool: null,
              homeAddress: '1 Harbor Street',
              contactPhone: '555 0100',
              emergencyName: 'Alan Hopper',
              emergencyPhone: '555 0101',
              message: null,
              signedName: 'Grace Hopper',
            },
          },
        );
        assert.equal(saved.response.status, 200, JSON.stringify(saved.error));
        const submitted = await client.POST(
          '/api/v1/applications/{applicationId}/submission',
          { params: { path: { applicationId } } },
        );
        assert.equal(submitted.response.status, 200);
      };
      const lena = await apply(family, 'Lena');
      const started = await checklist(lena.applicationId);
      assert.deepEqual(started.data?.levels, ['Grade 4', 'Grade 5']);
      const draftStatus = await statusOf(lena.applicationId);
      assert.equal(draftStatus['signature'], 'todo');
      assert.equal(draftStatus['submission'], 'todo');
      assert.equal(draftStatus['decision'], 'waiting');
      await complete(lena.applicationId);
      const sent = await statusOf(lena.applicationId);
      assert.equal(sent['signature'], 'done');
      assert.equal(sent['submission'], 'done');
      const ada = await apply(stranger, 'Ada');
      await complete(ada.applicationId);
      assert.equal((await checklist(lena.applicationId)).response.status, 404);

      await signIn('staff-a');
      const admit = (applicationId: string) =>
        client.POST('/api/v1/applications/{applicationId}/decisions', {
          params: { path: { applicationId } },
          body: {
            decision: 'admit',
            reason: 'A place is offered.',
            idempotencyKey: `${applicationId}-admit`,
          },
        });
      const offered = await admit(lena.applicationId);
      assert.equal(offered.response.status, 200, JSON.stringify(offered.error));
      const full = await admit(ada.applicationId);
      assert.equal(full.response.status, 422);
      assert.match(JSON.stringify(full.error), /No seats are left/);
      const grade4 = (await readLevels()).data?.items[0];
      assert.deepEqual(grade4, {
        level: 'Grade 4',
        seats: 1,
        taken: 1,
        waiting: 1,
      });
      await setLevels([{ level: 'Grade 4', seats: 2 }]);
      assert.equal((await admit(ada.applicationId)).response.status, 200);
      as(family);
      assert.equal((await statusOf(lena.applicationId))['offer'], 'todo');

      // A guardian asks for a correction; enrollment staff answer.
      const ask = (idempotencyKey: string) =>
        client.POST('/api/v1/learners/{learnerId}/record-correction-requests', {
          params: { path: { learnerId: lena.personId } },
          body: {
            operationId: OPERATION,
            recordField: 'birth_date',
            message: 'The month is wrong.',
            idempotencyKey,
          },
        });
      const requests = async () =>
        (
          await client.GET('/api/v1/learner-requests', {
            params: { query: { operationId: OPERATION } },
          })
        ).data?.items ?? [];
      const asked = await ask('birth-month');
      assert.equal(asked.response.status, 200, JSON.stringify(asked.error));
      assert.equal((await ask('birth-month-again')).response.status, 409);
      const answer = () =>
        client.POST('/api/v1/learner-requests/{requestId}/answer', {
          params: { path: { requestId: asked.data?.requestId ?? '' } },
          body: { outcome: 'changed', reply: 'Corrected, thank you.' },
        });
      assert.equal((await answer()).response.status, 404);
      for (const other of [() => as(stranger), () => signIn('outsider')]) {
        await other();
        assert.equal((await ask('not-theirs')).response.status, 404);
        assert.deepEqual(await requests(), []);
        assert.equal((await answer()).response.status, 404);
      }
      await signIn('staff-a');
      assert.equal((await requests())[0]?.mayAnswer, true);
      assert.equal((await answer()).response.status, 200);
      as(family);
      assert.equal((await requests())[0]?.reply, 'Corrected, thank you.');

      // Lesson content is written in a draft and fixed once approved.
      await signIn('staff-a');
      const headers = contextHeaders(ORGANIZATION, OPERATION);
      const drafted = await client.POST('/api/v1/curriculum/drafts', {
        headers,
        body: {
          operationId: OPERATION,
          title: 'Fractions',
          code: 'FRAC-1',
          revision: 1,
          units: [
            {
              title: 'Unit 1',
              lessons: [
                {
                  title: 'Halves',
                  activities: [{ title: 'Fold paper', kind: 'practice' }],
                },
              ],
            },
          ],
          idempotencyKey: 'fractions-draft',
        },
      });
      const courseVersionId = drafted.data?.courseVersionId ?? '';
      const lessons = () =>
        client.GET('/api/v1/curriculum/versions/{courseVersionId}/lessons', {
          params: { path: { courseVersionId } },
        });
      const lesson = (await lessons()).data?.items[0];
      assert.equal(lesson?.title, 'Halves');
      const write = (teacherGuide: string | null) =>
        client.PUT('/api/v1/curriculum/lessons/{lessonId}/content', {
          params: { path: { lessonId: lesson?.lessonId ?? '' } },
          body: {
            teacherGuide,
            activities: [
              {
                activityId: lesson?.activities[0]?.activityId ?? '',
                instructions: 'Fold the page in two.',
              },
            ],
          },
        });
      const wrote = await write('Bring spare paper.');
      assert.equal(wrote.response.status, 200, JSON.stringify(wrote.error));
      const written = (await lessons()).data;
      assert.equal(written?.editable, true);
      assert.equal(written?.items[0]?.teacherGuide, 'Bring spare paper.');
      assert.equal(
        written?.items[0]?.activities[0]?.instructions,
        'Fold the page in two.',
      );
      for (const other of [() => as(family), () => signIn('outsider')]) {
        await other();
        assert.equal((await lessons()).response.status, 404);
        assert.equal((await write('Mine')).response.status, 404);
      }
      await signIn('staff-a');
      const approved = await client.POST('/api/v1/curriculum/reviews', {
        headers,
        body: {
          operationId: OPERATION,
          courseVersionId,
          decision: 'approved',
          idempotencyKey: 'fractions-review',
        },
      });
      assert.equal(approved.response.status, 200);
      assert.equal((await lessons()).data?.editable, false);
      assert.equal((await write('Later')).response.status, 422);

      for (const table of [
        'admission_level_limits',
        'learner_requests',
        'lesson_teacher_guides',
      ])
        assert.throws(() =>
          read(
            `BEGIN; SET LOCAL ROLE becomuna_app; SELECT count(*) FROM ${table}; COMMIT;`,
          ),
        );
    } finally {
      await api.close();
    }
  },
);
