import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import {
  accountMailbox,
  appointStaff,
  approveRoomSupervisor,
  approveLaunch,
  contextHeaders,
  createAccount,
  foundSite,
  giveSiteAddress,
  joinClass,
  offerProgram,
  openClass,
  platformOperator,
  publishCurriculum,
  scheduleSession,
} from './support/builders.js';
import {
  disposableRun,
  startDisposableApi,
  type DisposableApi,
} from './support/disposable-api.js';

const HOUR = 3_600_000;
/** How long after a session its staff may record and correct attendance. */
const STAFF_WINDOW = 96 * HOUR;
const at = (milliseconds: number) =>
  new Date(Date.now() + milliseconds).toISOString();

void test(
  'Teachers and facilitators record attendance for their own sessions with only their own roles; nobody else does, and the office corrects it',
  disposableRun,
  async (context) => {
    let api: DisposableApi | undefined;
    try {
      const mailbox = accountMailbox();
      api = await startDisposableApi({
        database: 'becomuna_test_session_attendance',
        app: mailbox.options,
      });
      const running = api;
      const { client, credentials } = api;
      type Person = { credential: string; personId: string };
      const as = (person: { credential: string }) =>
        credentials.replace(person.credential);
      const ok = <T>(answer: {
        response: Response;
        data?: T;
        error?: unknown;
      }): T => {
        assert.ok(
          answer.response.ok,
          `${answer.response.url}: ${answer.response.status} ${JSON.stringify(answer.error)}`,
        );
        return answer.data as T;
      };
      const refused = async (
        answer: Promise<{ response: Response }>,
        ...statuses: number[]
      ) => {
        const { status } = (await answer).response;
        assert.ok(statuses.includes(status), `answered ${status}`);
      };
      const account = async (name: string): Promise<Person> => {
        const made = await createAccount(running, mailbox, {
          email: `${name.toLowerCase()}@example.test`,
          purpose: 'personal',
          givenName: name,
          familyName: 'Hopper',
        });
        return {
          credential: made.credential ?? '',
          personId: made.personId,
        };
      };

      const office = await foundSite(api, mailbox, {
        email: 'office@example.test',
        siteName: 'Harbor Site',
      });
      const elsewhere = await foundSite(api, mailbox, {
        email: 'elsewhere@example.test',
        siteName: 'Hill Site',
      });
      const operator = await platformOperator(api);
      api.selectOrganization(undefined);
      as(office);
      await giveSiteAddress(api, office);
      await approveLaunch(api, office, operator);
      const { organizationId, operationId, siteId } = office;
      const headers = contextHeaders(organizationId, operationId);

      const teacher = await account('Grace');
      const facilitator = await account('Sam');
      const assistant = await account('Alan');
      const otherTeacher = await account('Mary');
      const learners = [await account('Ada'), await account('Joan')] as const;

      as(office);
      const { deploymentId } = await offerProgram(api, {
        operationId,
        title: 'Garden skills',
        key: 'garden-program',
      });
      const place = (
        title: string,
        key: string,
        deliveryMode: 'onsite' | 'facilitated',
      ) => openClass(running, { deploymentId, title, key, deliveryMode });
      const { classId: onsiteId } = await place(
        'Planting',
        'garden-onsite',
        'onsite',
      );
      const { classId: roomId } = await place(
        'Planting by video',
        'garden-room',
        'facilitated',
      );
      const { classId: otherId } = await place(
        'Composting',
        'garden-other',
        'onsite',
      );
      const { courseVersionId } = await publishCurriculum(api, {
        organizationId,
        operationId,
        key: 'garden-course',
        adoptForClassId: onsiteId,
        draft: {
          title: 'Garden skills',
          code: 'GARDEN-1',
          revision: 1,
          units: [
            {
              title: 'Start',
              lessons: [
                {
                  title: 'Soil',
                  activities: [{ title: 'Read about soil', kind: 'reading' }],
                },
              ],
            },
          ],
        },
      });
      ok(
        await client.POST('/api/v1/classes/{classId}/curriculum-adoptions', {
          headers,
          params: { path: { classId: roomId } },
          body: { courseVersionId, idempotencyKey: 'garden-room-adopt' },
        }),
      );

      const appoint = (
        person: Person,
        classId: string,
        roleCode: 'teacher' | 'room_facilitator',
        staffRole: 'teacher' | 'facilitator' | 'assistant',
      ) =>
        appointStaff(running, {
          organizationId,
          operationId,
          classId,
          administrator: office,
          person,
          roleCode,
          staffRole,
          from: at(-2 * HOUR),
        });
      await appoint(teacher, onsiteId, 'teacher', 'teacher');
      await appoint(assistant, onsiteId, 'teacher', 'assistant');
      await appoint(otherTeacher, otherId, 'teacher', 'teacher');
      const { placementId } = await appoint(
        facilitator,
        roomId,
        'room_facilitator',
        'facilitator',
      );
      for (const [index, learner] of learners.entries()) {
        as(learner);
        for (const classId of [onsiteId, roomId]) {
          await joinClass(api, {
            classId,
            personId: learner.personId,
            key: `learner-${index}-${classId}`,
          });
        }
      }

      const schedule = async (
        classId: string,
        startsAt: string,
        endsAt: string,
      ) => {
        as(office);
        const eventId = randomUUID();
        // A new school has no calendar yet, and names none.
        const { occurrenceId } = await scheduleSession(running, {
          organizationId,
          operationId,
          classId,
          session: {
            occurrenceId: randomUUID(),
            eventId,
            title: 'Soil',
            startsAt,
            endsAt,
          },
        });
        return { occurrenceId, eventId, endsAt };
      };
      const session = (occurrenceId: string) => ({
        headers,
        params: { path: { occurrenceId } },
      });
      const open = async (occurrenceId: string) => {
        const runId = randomUUID();
        ok(
          await client.POST('/api/v1/class-sessions/{occurrenceId}/open', {
            ...session(occurrenceId),
            body: { runId },
          }),
        );
        return runId;
      };
      const finish = async (occurrenceId: string, runId: string) =>
        ok(
          await client.POST('/api/v1/class-sessions/{occurrenceId}/finish', {
            ...session(occurrenceId),
            body: { runId, eventId: randomUUID(), requestId: randomUUID() },
          }),
        );
      const roster = async (occurrenceId: string) => {
        const { items } = ok(
          await client.GET(
            '/api/v1/class-sessions/{occurrenceId}/participants',
            session(occurrenceId),
          ),
        );
        const of = (learner: Person) => {
          const found = items.find(
            (item) => item.personId === learner.personId,
          );
          assert.ok(found, 'the learner is on the roster');
          return found.id;
        };
        assert.equal(items.length, learners.length);
        return [of(learners[0]), of(learners[1])] as const;
      };
      const mayRecord = async (occurrenceId: string) =>
        ok(
          await client.GET(
            '/api/v1/class-sessions/{occurrenceId}/attendance-verification',
            session(occurrenceId),
          ),
        );
      const record = (
        participantId: string,
        state: 'present' | 'late' | 'absent' | 'excused',
        more: {
          revisionId?: string;
          expectedHead?: string | null;
          runId?: string;
          explanation?: string;
        } = {},
      ) =>
        client.POST('/api/v1/session-participants/{participantId}/attendance', {
          headers,
          params: { path: { participantId } },
          body: { revisionId: randomUUID(), state, ...more },
        });
      const history = async (occurrenceId: string) =>
        ok(
          await client.GET(
            '/api/v1/class-sessions/{occurrenceId}/attendance',
            session(occurrenceId),
          ),
        ).items;
      /** Attendance still to record on the signed-in person's Work list. */
      const toRecord = async (occurrenceId: string) =>
        ok(
          await client.GET('/api/v1/me/work-items', {
            headers,
            params: {
              query: {
                today: at(0).slice(0, 10),
                startsAt: at(-12 * HOUR),
                endsAt: at(12 * HOUR),
                kind: 'session-attendance',
              },
            },
          }),
        ).items.find((item) => item.recordId === occurrenceId);

      await context.test('a teacher in the room', async () => {
        const { occurrenceId, endsAt } = await schedule(
          onsiteId,
          at(-HOUR / 2),
          at(25_000),
        );
        as(teacher);
        const mine = ok(
          await client.GET(
            '/api/v1/class-sessions/{occurrenceId}',
            session(occurrenceId),
          ),
        );
        assert.deepEqual(
          [mine.id, mine.classId, mine.state, mine.deliveryMode, mine.runId],
          [occurrenceId, onsiteId, 'scheduled', 'onsite', null],
        );
        assert.equal(
          (await mayRecord(occurrenceId)).verificationOpen,
          false,
          'nothing to record before the session opens',
        );
        const runId = await open(occurrenceId);
        const [ada, joan] = await roster(occurrenceId);
        assert.deepEqual(await mayRecord(occurrenceId), {
          requiresVerification: false,
          runId: null,
          closesAt: new Date(Date.parse(endsAt) + STAFF_WINDOW).toISOString(),
          verificationOpen: true,
        });

        const revisionId = randomUUID();
        ok(await record(ada, 'present', { revisionId }));
        ok(await record(ada, 'present', { revisionId }));
        await refused(record(ada, 'late'), 409);
        ok(await record(ada, 'late', { expectedHead: revisionId }));

        // The rest of the school, another school and the learner cannot.
        for (const person of [
          assistant,
          otherTeacher,
          elsewhere,
          learners[1],
        ]) {
          as(person);
          await refused(record(joan, 'present'), 403, 404);
          await refused(
            client.GET(
              '/api/v1/class-sessions/{occurrenceId}',
              session(occurrenceId),
            ),
            403,
            404,
          );
        }

        // The session is over: what is missing is on the teacher's Work list.
        as(teacher);
        await delay(Math.max(0, Date.parse(endsAt) + 1_000 - Date.now()));
        await finish(occurrenceId, runId);
        const waiting = await toRecord(occurrenceId);
        assert.deepEqual([waiting?.count, waiting?.total], [1, 2]);
        const mark = randomUUID();
        // Only an absence needs a reason.
        await refused(record(joan, 'absent', { revisionId: mark }), 422);
        ok(
          await record(joan, 'absent', {
            revisionId: mark,
            explanation: 'Her family wrote that she is ill.',
          }),
        );
        assert.equal(await toRecord(occurrenceId), undefined);

        // The office corrects it, and every earlier entry stays.
        as(office);
        const theirs = await mayRecord(occurrenceId);
        assert.deepEqual(
          [theirs.closesAt, theirs.verificationOpen],
          [null, true],
        );
        ok(
          await record(joan, 'excused', {
            expectedHead: mark,
            explanation: 'A doctor’s note came in.',
          }),
        );
        as(teacher);
        const entries = await history(occurrenceId);
        assert.deepEqual(
          entries.map((item) => [item.state, item.isCurrent]).sort(),
          [
            ['absent', false],
            ['excused', true],
            ['late', true],
            ['present', false],
          ],
        );
        assert.equal(
          entries.find((item) => item.state === 'excused')?.recordedBy,
          office.personId,
        );

        // It ends with the assignment.
        as(office);
        ok(
          await client.POST(
            '/api/v1/organizations/{organizationId}/people/{personId}/offboarding',
            {
              headers: contextHeaders(organizationId),
              params: { path: { organizationId, personId: teacher.personId } },
              body: { reason: 'Left the school.' },
            },
          ),
        );
        as(teacher);
        const head = entries.find((item) => item.state === 'late');
        assert.ok(head);
        await refused(
          record(ada, 'present', { expectedHead: head.revisionId }),
          403,
          404,
        );
      });

      await context.test('a facilitator in a supervised room', async () => {
        as(office);
        const spaceId = randomUUID();
        ok(
          await client.POST('/api/v1/organizations/{organizationId}/spaces', {
            headers,
            params: { path: { organizationId } },
            body: {
              id: spaceId,
              siteId,
              name: 'Oak room',
              kind: 'classroom',
              capacity: 10,
            },
          }),
        );
        await approveRoomSupervisor(running, {
          organizationId,
          operationId,
          personId: facilitator.personId,
          placementId,
        });
        // Only people approved before a session starts can supervise it.
        const startsAt = at(4_000);
        const { occurrenceId, eventId } = await schedule(
          roomId,
          startsAt,
          at(HOUR),
        );
        ok(
          await client.POST(
            '/api/v1/class-sessions/{occurrenceId}/room-reservations',
            {
              ...session(occurrenceId),
              body: { spaceId, reservationId: randomUUID() },
            },
          ),
        );
        const blockId = randomUUID();
        const supervisionStaffId = randomUUID();
        ok(
          await client.POST('/api/v1/supervision-blocks', {
            headers,
            body: { blockId, eventId, spaceId },
          }),
        );
        ok(
          await client.POST(
            '/api/v1/supervision-blocks/{blockId}/staff-assignments',
            {
              headers,
              params: { path: { blockId } },
              body: {
                assignmentId: placementId,
                personId: facilitator.personId,
                supervisionStaffId,
                role: 'primary',
              },
            },
          ),
        );
        const duty = async (action: 'check_in' | 'check_out') =>
          ok(
            await client.POST(
              '/api/v1/supervision-assignments/{supervisionStaffId}/duty',
              {
                headers,
                params: { path: { supervisionStaffId } },
                body: {
                  eventId: randomUUID(),
                  requestId: randomUUID(),
                  action,
                },
              },
            ),
          );
        as(facilitator);
        await delay(Math.max(0, Date.parse(startsAt) + 500 - Date.now()));
        await refused(
          client.POST('/api/v1/class-sessions/{occurrenceId}/open', {
            ...session(occurrenceId),
            body: { runId: randomUUID() },
          }),
          403,
          404,
        );
        await duty('check_in');
        const runId = await open(occurrenceId);
        const [ada, joan] = await roster(occurrenceId);

        // The exact run, and a reason only for an absence.
        await refused(record(ada, 'present'), 403, 404);
        await refused(record(ada, 'absent', { runId }), 422);
        const first = randomUUID();
        ok(
          await record(ada, 'present', {
            revisionId: first,
            runId,
          }),
        );
        ok(await record(joan, 'late', { runId }));
        as(otherTeacher);
        await refused(
          record(ada, 'absent', {
            expectedHead: first,
            runId,
            explanation: 'Not seen.',
          }),
          403,
          404,
        );

        as(facilitator);
        await duty('check_out');
        await finish(occurrenceId, runId);
        const held = ok(
          await client.GET(
            '/api/v1/class-sessions/{occurrenceId}',
            session(occurrenceId),
          ),
        );
        assert.ok(held.actualEnd);
        const window = await mayRecord(occurrenceId);
        assert.deepEqual(
          [
            window.requiresVerification,
            window.runId,
            window.verificationOpen,
            window.closesAt,
          ],
          [
            true,
            runId,
            true,
            new Date(Date.parse(held.actualEnd) + STAFF_WINDOW).toISOString(),
          ],
        );
        const second = randomUUID();
        ok(
          await record(ada, 'late', {
            revisionId: second,
            expectedHead: first,
            runId,
          }),
        );

        // The office gives the same run and its own reason.
        as(office);
        assert.equal((await mayRecord(occurrenceId)).runId, runId);
        await refused(
          record(ada, 'excused', { expectedHead: second }),
          403,
          404,
        );
        ok(
          await record(ada, 'excused', {
            expectedHead: second,
            runId,
            explanation: 'A parent called before the session.',
          }),
        );
      });
    } finally {
      await api?.close();
    }
  },
);
