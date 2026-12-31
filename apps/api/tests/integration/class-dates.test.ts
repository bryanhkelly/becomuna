import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import type { paths } from '@becomuna/sdk';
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
  platformOperator,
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

/** A class of another school. */
const ELSEWHERE = 'f1000000-0000-4000-8000-000000000032';
const ZONE = 'America/New_York';

type Check = NonNullable<
  paths['/api/v1/classes/{classId}/date-checks']['post']['requestBody']
>['content']['application/json'];
type Creation = NonNullable<
  paths['/api/v1/classes/{classId}/session-patterns/{patternId}']['put']['requestBody']
>['content']['application/json'];
type Found =
  paths['/api/v1/classes/{classId}/date-checks']['post']['responses'][200]['content']['application/json']['items'][number];

/** A day at the school, some days from today. */
const schoolDay = (offset: number) => {
  const today = new Intl.DateTimeFormat('en-CA', {
    timeZone: ZONE,
    dateStyle: 'short',
  }).format(new Date());
  const date = new Date(`${today}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
};
const at = (instant: string) =>
  new Intl.DateTimeFormat('sv-SE', {
    timeZone: ZONE,
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(new Date(instant));
/** Six in the morning, every day. */
const daily = (startTime = '06:00', endTime?: string) =>
  [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({
    weekday,
    startTime,
    ...(endTime ? { endTime } : {}),
  }));
const datesOf = (items: readonly Found[] = []) =>
  items
    .filter((item) => item.chosen)
    .map(({ date, startTime, plannedSession }) => ({
      date,
      startTime,
      ...(plannedSession ? { plannedSession } : {}),
    }));

// Clock changes, several sessions on one day, each reason a date cannot be
// used and which lessons follow are proven in scenarios/class_dates.sql.
void test(
  'staff set up the dates of a class from its published course, move the rest, and cancel one with its lessons moving along',
  disposableRun,
  async (context) => {
    const store = curriculumStore();
    const mailbox = accountMailbox();
    let api: DisposableApi | undefined;
    try {
      api = await startDisposableApi({
        database: 'becomuna_test_class_dates',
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
      const learner = await account('learner@example.test', 'Ada');
      as(founder);
      await giveSiteAddress(api, founder);
      const { organizationId, operationId } = founder;
      const headers = contextHeaders(organizationId, operationId);
      const inClass = (classId: string) => ({
        headers,
        params: { path: { classId } },
      });
      const setup = (classId: string) =>
        client.GET('/api/v1/classes/{classId}/date-setup', inClass(classId));
      const check = (classId: string, body: Partial<Check> = {}) =>
        client.POST('/api/v1/classes/{classId}/date-checks', {
          ...inClass(classId),
          body: {
            slots: daily(),
            firstDate: schoolDay(5),
            timezone: ZONE,
            ...body,
          },
        });
      const create = (
        classId: string,
        body: Partial<Creation> & Pick<Creation, 'dates'>,
        patternId: string = randomUUID(),
      ) =>
        client.PUT('/api/v1/classes/{classId}/session-patterns/{patternId}', {
          headers,
          params: { path: { classId, patternId } },
          body: {
            slots: daily(),
            timezone: ZONE,
            ...body,
          },
        });
      const change = (
        classId: string,
        sessions: {
          sessionId: string;
          date: string;
          startTime: string;
          expectedStart: string;
          expectedEnd: string;
        }[],
        startTime = '06:00',
      ) =>
        client.POST('/api/v1/classes/{classId}/date-changes', {
          ...inClass(classId),
          body: { slots: daily(startTime), sessions, timezone: ZONE },
        });
      const cancel = (
        classId: string,
        sessions: {
          sessionId: string;
          expectedStart: string;
          expectedEnd: string;
        }[],
        moveLessons: boolean,
      ) =>
        client.POST('/api/v1/classes/{classId}/date-cancellations', {
          ...inClass(classId),
          body: { sessions, moveLessons },
        });
      const lessonOrder = (classId: string, cancelSessionIds: string[]) =>
        client.POST('/api/v1/classes/{classId}/lesson-order-checks', {
          ...inClass(classId),
          body: { cancelSessionIds },
        });
      const upcoming = async (classId: string) => {
        const read = await setup(classId);
        assert.ok(read.data, JSON.stringify(read.error));
        return read.data.upcoming;
      };

      // A published course whose plan has three sessions, the last without a
      // lesson of its own.
      const author = curriculumAuthor(api, store, founder);
      const plan = examplePlan();
      plan.courses[0]!.deliveryPlans[0]!.sessions.push({
        ...plan.courses[0]!.deliveryPlans[0]!.sessions[0]!,
        key: 's3',
        title: 'Session 3: Share your plan',
        minutes: 45,
        lessonKeys: [],
      });
      const imported = await author.importPlan(await author.uploadJson(plan));
      assert.ok(imported.data, JSON.stringify(imported.error));
      const { importId } = imported.data;
      await author.loadFiles(importId, 'files', exampleFiles());
      const { courseVersionId } = await author.release(importId);
      const { deploymentId } = await offerProgram(api, {
        operationId,
        title: 'Air quality basics',
        key: 'dates',
      });
      const { classId } = await openClass(api, {
        deploymentId,
        title: 'Air quality basics',
        key: 'dates',
        deliveryMode: 'onsite',
        sessionCount: 0,
        startsInDays: 0,
      });
      const { classId: writing } = await openClass(api, {
        deploymentId,
        title: 'Writing',
        key: 'dates-writing',
        deliveryMode: 'online_live',
        sessionCount: 0,
        startsInDays: 0,
      });
      const adopted = await client.POST(
        '/api/v1/classes/{classId}/curriculum-adoptions',
        {
          ...inClass(classId),
          body: { courseVersionId, idempotencyKey: 'dates-adopt' },
        },
      );
      assert.ok(adopted.data, JSON.stringify(adopted.error));
      const unstaffed = await check(classId, {
        sessions: 1,
        planKey: 'onsite',
      });
      assert.equal(unstaffed.data?.items[0]?.problem, 'no_teacher');
      await appointTeacher(api, {
        organizationId,
        operationId,
        classId,
        administrator: founder,
        teacher,
      });
      const assigned = await client.POST(
        '/api/v1/classes/{classId}/staff-assignments',
        {
          ...inClass(writing),
          body: {
            personId: teacher.personId,
            assignmentId: randomUUID(),
            role: 'teacher',
            validFrom: new Date().toISOString(),
          },
        },
      );
      assert.ok(assigned.response.ok, JSON.stringify(assigned.error));
      as(learner);
      await joinClass(api, {
        classId: writing,
        personId: learner.personId,
        key: 'dates',
      });
      as(founder);
      const spaceId = randomUUID();
      const room = await client.POST(
        '/api/v1/organizations/{organizationId}/spaces',
        {
          headers,
          params: { path: { organizationId } },
          body: {
            id: spaceId,
            siteId: founder.siteId,
            name: 'Room 1',
            kind: 'classroom',
            capacity: 20,
          },
        },
      );
      assert.equal(room.response.status, 201, JSON.stringify(room.error));
      const closure = await client.PUT('/api/v1/school-closures/{closureId}', {
        headers,
        params: { path: { closureId: randomUUID() } },
        body: {
          operationId,
          name: 'Founders day',
          kind: 'holiday',
          startsOn: schoolDay(6),
          endsOn: schoolDay(6),
          timezone: ZONE,
        },
      });
      assert.equal(closure.response.status, 200, JSON.stringify(closure.error));

      await context.test('the plan of the course gets its dates', async () => {
        const before = await setup(classId);
        assert.equal(before.response.status, 200, JSON.stringify(before.error));
        assert.deepEqual(before.data?.upcoming, []);
        const [planned] = before.data?.plans ?? [];
        assert.deepEqual(
          planned?.sessions.map((item) => [
            item.number,
            item.title,
            item.minutes,
            item.lessons,
            item.startsAt,
          ]),
          [
            [
              1,
              'Session 1: Read the air',
              60,
              ['Read the Air Quality Index'],
              null,
            ],
            [
              2,
              'Session 2: Plan for smoke',
              60,
              ['Make a smoke-day plan'],
              null,
            ],
            [3, 'Session 3: Share your plan', 45, [], null],
          ],
        );
        const planKey = planned?.key ?? '';

        const shown = await check(classId, { planKey, spaceId });
        assert.equal(shown.response.status, 200, JSON.stringify(shown.error));
        assert.deepEqual(
          shown.data?.items.map((item) => [
            at(item.startsAt),
            item.place,
            item.chosen,
            item.chosen ? item.title : item.clashes[0]?.title,
          ]),
          [
            [
              `${schoolDay(5)} 06:00`,
              'in_person',
              true,
              'Session 1: Read the air',
            ],
            [`${schoolDay(6)} 06:00`, 'in_person', false, 'Founders day'],
            [
              `${schoolDay(7)} 06:00`,
              'in_person',
              true,
              'Session 2: Plan for smoke',
            ],
            [
              `${schoolDay(8)} 06:00`,
              'in_person',
              true,
              'Session 3: Share your plan',
            ],
          ],
        );
        const dates = datesOf(shown.data?.items);
        const wanted = { dates, planKey, spaceId };
        // Something else than was shown: nothing is created.
        const other = await create(classId, {
          ...wanted,
          dates: [{ ...dates[0]!, plannedSession: 2 }],
        });
        assert.equal(other.response.status, 409);
        const unasked = await create(classId, {
          ...wanted,
          dates: [
            { date: schoolDay(6), startTime: '06:00', plannedSession: 1 },
          ],
        });
        assert.equal(unasked.error?.code, 'schedule_clash');
        assert.deepEqual(await upcoming(classId), []);

        const patternId = randomUUID();
        const created = await create(classId, wanted, patternId);
        assert.equal(
          created.response.status,
          200,
          JSON.stringify(created.error),
        );
        assert.deepEqual(created.data, {
          patternId,
          sessions: 3,
          repeated: false,
        });
        assert.equal(
          (await create(classId, wanted, patternId)).data?.repeated,
          true,
        );
        assert.deepEqual(
          (await upcoming(classId)).map((item) => [
            item.title,
            item.place,
            item.room,
            item.lessons,
            item.changeable,
          ]),
          [
            [
              'Session 1: Read the air',
              'in_person',
              'Room 1',
              ['Read the Air Quality Index'],
              true,
            ],
            [
              'Session 2: Plan for smoke',
              'in_person',
              'Room 1',
              ['Make a smoke-day plan'],
              true,
            ],
            ['Session 3: Share your plan', 'in_person', 'Room 1', [], true],
          ],
        );
        const schedule = await client.GET(
          '/api/v1/classes/{classId}/schedule',
          {
            ...inClass(classId),
            params: { path: { classId }, query: { limit: 10 } },
          },
        );
        assert.deepEqual(
          schedule.data?.items.map((item) => item.place),
          ['in_person', 'in_person', 'in_person'],
          JSON.stringify(schedule.error),
        );
      });

      await context.test('the rest moves together, after a look', async () => {
        const sessions = await upcoming(classId);
        const shown = await check(classId, {
          sessionIds: sessions.map((item) => item.sessionId),
          firstDate: schoolDay(7),
          slots: daily('07:00'),
        });
        assert.equal(shown.response.status, 200, JSON.stringify(shown.error));
        const moves = (shown.data?.items ?? []).map((item) => ({
          sessionId: item.sessionId ?? '',
          date: item.date,
          startTime: item.startTime,
          expectedStart: item.movesFrom ?? '',
          expectedEnd: item.movesFromEnd ?? '',
        }));
        const moved = await change(classId, moves, '07:00');
        assert.equal(moved.response.status, 200, JSON.stringify(moved.error));
        assert.deepEqual(moved.data, { changed: 3 });
        assert.deepEqual(
          (await upcoming(classId)).map((item) => [
            at(item.startsAt),
            item.room,
            item.lessons.length,
          ]),
          [7, 8, 9].map((offset, place) => [
            `${schoolDay(offset)} 07:00`,
            'Room 1',
            place < 2 ? 1 : 0,
          ]),
        );
        // Times that somebody else changed meanwhile are not overwritten.
        const [first] = moves;
        const late = await change(classId, [
          { ...first!, date: schoolDay(12), startTime: '06:00' },
        ]);
        assert.equal(late.response.status, 409, JSON.stringify(late.error));
      });

      await context.test('one is cancelled, lessons move along', async () => {
        const [first] = await upcoming(classId);
        const order = await lessonOrder(classId, [first?.sessionId ?? '']);
        assert.deepEqual(
          order.data?.items.map((item) => [
            item.plannedSession,
            item.startsAt && at(item.startsAt),
            item.moves,
          ]),
          [
            [1, `${schoolDay(8)} 07:00`, true],
            [2, `${schoolDay(9)} 07:00`, true],
            [3, null, false],
          ],
          JSON.stringify(order.error),
        );
        const gone = await cancel(
          classId,
          [
            {
              sessionId: first?.sessionId ?? '',
              expectedStart: first?.startsAt ?? '',
              expectedEnd: first?.endsAt ?? '',
            },
          ],
          true,
        );
        assert.equal(gone.response.status, 200, JSON.stringify(gone.error));
        assert.deepEqual(gone.data, {
          cancelled: 1,
          lessonsMoved: 2,
          withoutDate: 1,
        });
        assert.deepEqual(
          (await upcoming(classId)).map((item) => item.title),
          ['Session 1: Read the air', 'Session 2: Plan for smoke'],
        );
        // What has no date now can get one.
        const left = await check(classId, {
          planKey: 'onsite',
          firstDate: schoolDay(12),
        });
        assert.deepEqual(
          left.data?.items.map((item) => item.plannedSession),
          [3],
        );
      });

      await context.test(
        'a room and people that are busy are shown, and one notice is sent',
        async () => {
          const weekly = {
            slots: daily('06:00', '07:30'),
            firstDate: schoolDay(8),
            sessions: 2,
          };
          const [first] = (await check(writing, weekly)).data?.items ?? [];
          assert.deepEqual(
            first?.clashes.map((clash) => [clash.kind, clash.title]),
            [['staff', 'Session 1: Read the air']],
          );
          // An online class needs no room; the same time in the room is taken.
          const third = await openClass(api!, {
            deploymentId,
            title: 'Pottery',
            key: 'dates-pottery',
            deliveryMode: 'onsite',
            sessionCount: 0,
            startsInDays: 0,
          });
          const pottery = await client.POST(
            '/api/v1/classes/{classId}/staff-assignments',
            {
              ...inClass(third.classId),
              body: {
                personId: teacher.personId,
                assignmentId: randomUUID(),
                role: 'teacher',
                validFrom: new Date().toISOString(),
              },
            },
          );
          assert.ok(pottery.response.ok, JSON.stringify(pottery.error));
          const [held] =
            (await check(third.classId, { ...weekly, spaceId })).data?.items ??
            [];
          // Before a teacher joins a class that meets when they teach.
          const staffClashes = (personId: string) =>
            client.GET('/api/v1/classes/{classId}/staff-clashes', {
              headers,
              params: { path: { classId }, query: { personId } },
            });
          const none = await staffClashes(teacher.personId);
          assert.deepEqual(none.data?.items, [], JSON.stringify(none.error));
          assert.ok(
            [403, 404].includes(
              (await staffClashes(learner.personId)).response.status,
            ),
          );
          assert.deepEqual(
            [
              held?.problem,
              held?.clashes.map((clash) => [clash.kind, clash.title]),
            ],
            ['room_taken', [['room', 'Session 1: Read the air']]],
          );
          const { data } = await check(writing, {
            ...weekly,
            firstDate: schoolDay(14),
          });
          const created = await create(writing, {
            slots: weekly.slots,
            title: 'Morning writing',
            dates: datesOf(data?.items),
          });
          assert.equal(
            created.data?.sessions,
            2,
            JSON.stringify(created.error),
          );
          const accepted = await check(classId, {
            planKey: 'onsite',
            firstDate: schoolDay(14),
            slots: daily('06:30'),
          });
          const doubled = await create(classId, {
            planKey: 'onsite',
            slots: daily('06:30'),
            dates: datesOf(accepted.data?.items),
            acceptedClashes:
              accepted.data?.items.flatMap((item) =>
                item.clashes.map((clash) => clash.key),
              ) ?? [],
          });
          assert.ok(doubled.data, JSON.stringify(doubled.error));
          assert.deepEqual(
            (await staffClashes(teacher.personId)).data?.items.map((item) => [
              item.title,
              item.otherTitle,
            ]),
            [['Session 3: Share your plan', 'Morning writing']],
          );
          const written = (await upcoming(writing)).filter(
            (item) => item.title === 'Morning writing',
          );
          const cancelled = await cancel(
            writing,
            written.map((item) => ({
              sessionId: item.sessionId,
              expectedStart: item.startsAt,
              expectedEnd: item.endsAt,
            })),
            false,
          );
          assert.equal(
            cancelled.data?.cancelled,
            2,
            JSON.stringify(cancelled.error),
          );
          assert.equal(
            database.read(
              `SELECT count(*)||' '||max(payload->>'sessions') FROM notifications
               WHERE person_id='${learner.personId}' AND payload->>'change'='cancelled'`,
            ),
            '1 2',
          );
        },
      );

      await context.test('refusals', async () => {
        assert.equal(
          (await check(writing, { timezone: 'Mars/Base', sessions: 1 }))
            .response.status,
          422,
        );
        const [session] = await upcoming(classId);
        const every = (id: string) => [
          setup(id),
          check(id, { sessions: 1 }),
          create(id, {
            title: 'x',
            slots: daily('06:00', '07:00'),
            dates: [{ date: schoolDay(20), startTime: '06:00' }],
          }),
          change(id, [
            {
              sessionId: session?.sessionId ?? '',
              date: schoolDay(20),
              startTime: '06:00',
              expectedStart: session?.startsAt ?? '',
              expectedEnd: session?.endsAt ?? '',
            },
          ]),
          lessonOrder(id, []),
          cancel(id, [], true),
          client.GET('/api/v1/classes/{classId}/staff-clashes', {
            headers,
            params: {
              path: { classId: id },
              query: { personId: teacher.personId },
            },
          }),
        ];
        const refused = async (id: string) => {
          for (const attempt of every(id))
            assert.ok([403, 404].includes((await attempt).response.status));
        };
        await refused(ELSEWHERE);
        // Teaching the class is not placing its sessions.
        for (const person of [teacher, learner]) {
          as(person);
          await refused(classId);
        }
      });
    } finally {
      await api?.close();
    }
  },
);
