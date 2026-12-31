import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { contextHeaders } from './support/builders.js';
import {
  disposableRun,
  startDisposableApi,
  type DisposableApi,
} from './support/disposable-api.js';

const ORGANIZATION = 'f1000000-0000-4000-8000-000000000001';
const OPERATION = 'f1000000-0000-4000-8000-000000000006';
const CALENDAR = 'f1000000-0000-4000-8000-000000000040';
// One teacher has both; the reading class has nobody else.
const WRITING = 'f1000000-0000-4000-8000-000000000030';
const READING = 'f1000000-0000-4000-8000-000000000031';
const ELSEWHERE = 'f1000000-0000-4000-8000-000000000032';
const ZONE = 'America/Los_Angeles';
const hour = 3_600_000;
const day = 24 * hour;

// A private booking, a class of another program, the audit's content and
// repeated requests are proven in scenarios/class_schedule_clashes.sql.
void test(
  'staff are warned of a booked teacher or a closed day, and may go ahead',
  disposableRun,
  async () => {
    let api: DisposableApi | undefined;
    try {
      api = await startDisposableApi({
        database: 'becomuna_test_class_schedule_clashes',
      });
      const { client, signIn } = api;
      const headers = contextHeaders(ORGANIZATION, OPERATION);
      // 10 or 11 in the morning at the school, far from its midnight.
      const base = Math.ceil(Date.now() / day) * day + 10 * day + 18 * hour;
      const at = (hours: number) => new Date(base + hours * hour).toISOString();
      const check = (
        classId: string,
        from: number,
        to: number,
        occurrenceId?: string,
      ) =>
        client.GET('/api/v1/classes/{classId}/schedule-check', {
          headers,
          params: {
            path: { classId },
            query: {
              startsAt: at(from),
              endsAt: at(to),
              ...(occurrenceId ? { occurrenceId } : {}),
            },
          },
        });
      const session = (title: string, from: number, to: number) => ({
        occurrenceId: randomUUID(),
        eventId: randomUUID(),
        calendarId: CALENDAR,
        title,
        startsAt: at(from),
        endsAt: at(to),
      });
      const schedule = (
        classId: string,
        body: ReturnType<typeof session> & { acceptedClashes?: string[] },
      ) =>
        client.POST('/api/v1/classes/{classId}/sessions', {
          headers,
          params: { path: { classId } },
          body,
        });

      await signIn('staff-a');
      const free = await check(WRITING, 0, 2);
      assert.equal(free.response.status, 200, JSON.stringify(free.error));
      assert.deepEqual(free.data?.clashes, []);
      const writing = session('Essays', 0, 2);
      const first = await schedule(WRITING, writing);
      assert.equal(first.response.status, 200, JSON.stringify(first.error));

      // The same teacher, an hour into it: named, refused, then accepted.
      const busy = await check(READING, 1, 3);
      assert.deepEqual(busy.data?.clashes, [
        {
          key: busy.data?.clashes[0]?.key,
          kind: 'staff',
          personName: 'Grace Teacher',
          title: 'Essays',
          startsAt: at(0),
          endsAt: at(2),
          timezone: ZONE,
        },
      ]);
      const reading = session('Novels', 1, 3);
      const refused = await schedule(READING, reading);
      assert.equal(refused.response.status, 409);
      assert.equal(refused.error?.code, 'schedule_clash');
      const accepted = (busy.data?.clashes ?? []).map((clash) => clash.key);
      const placed = await schedule(READING, {
        ...reading,
        acceptedClashes: accepted,
      });
      assert.equal(placed.response.status, 200, JSON.stringify(placed.error));
      assert.equal(
        (await check(READING, 2, 3, reading.occurrenceId)).data?.clashes.length,
        0,
      );

      // A closed day warns too, and moving a session is checked the same way.
      const closed = new Intl.DateTimeFormat('en-CA', {
        timeZone: ZONE,
        dateStyle: 'short',
      }).format(new Date(base + 2 * day));
      const closure = await client.PUT('/api/v1/school-closures/{closureId}', {
        headers,
        params: { path: { closureId: randomUUID() } },
        body: {
          operationId: OPERATION,
          name: 'Founders day',
          kind: 'holiday',
          startsOn: closed,
          endsOn: closed,
          timezone: ZONE,
        },
      });
      assert.equal(closure.response.status, 200, JSON.stringify(closure.error));
      const move = (acceptedClashes?: string[]) =>
        client.POST('/api/v1/class-sessions/{occurrenceId}/reschedule', {
          headers,
          params: { path: { occurrenceId: reading.occurrenceId } },
          body: {
            expectedStart: at(1),
            expectedEnd: at(3),
            startsAt: at(48),
            endsAt: at(50),
            ...(acceptedClashes ? { acceptedClashes } : {}),
          },
        });
      const shut = await check(READING, 48, 50, reading.occurrenceId);
      assert.deepEqual(
        shut.data?.clashes.map((clash) => [clash.kind, clash.title]),
        [['closure', 'Founders day']],
      );
      // What was accepted for one time is not accepted for another.
      assert.equal((await move(accepted)).error?.code, 'schedule_clash');
      const moved = await move(shut.data?.clashes.map((clash) => clash.key));
      assert.equal(moved.response.status, 200, JSON.stringify(moved.error));
      assert.equal(
        api.database.read(
          `SELECT string_agg(details->'clashes'->0->>'kind',',' ORDER BY occurred_at)
           FROM audit_events WHERE action='class_schedule.clash_accepted'
             AND object_id='${reading.occurrenceId}'`,
        ),
        'staff,closure',
      );

      // Staff who place sessions read them, with the school's zone.
      const planned = (classId: string) =>
        client.GET('/api/v1/classes/{classId}/schedule', {
          headers,
          params: { path: { classId } },
        });
      const sessions = await planned(READING);
      assert.equal(sessions.response.status, 200);
      assert.deepEqual(
        sessions.data?.items
          .filter((item) => item.id === reading.occurrenceId)
          .map((item) => [item.startsAt, item.timezone]),
        [[at(48), ZONE]],
      );
      assert.equal((await planned(ELSEWHERE)).response.status, 404);
      assert.equal((await check(ELSEWHERE, 0, 2)).response.status, 404);
      assert.equal(
        (await check(READING, 0, 2, writing.occurrenceId)).response.status,
        404,
      );
      assert.equal((await check(READING, 2, 0)).response.status, 422);

      // The teacher reads the schedule and its zone, but does not place sessions.
      await signIn('teacher-a');
      assert.equal((await planned(READING)).response.status, 200);
      const teaching = await client.GET('/api/v1/teaching-classes', {
        headers,
      });
      assert.deepEqual(
        [...new Set(teaching.data?.items.map((item) => item.timezone))],
        [ZONE],
      );
      assert.equal((await check(READING, 0, 2)).response.status, 404);
      await signIn('outsider');
      assert.ok(
        [403, 404].includes((await check(READING, 0, 2)).response.status),
      );
      assert.ok([403, 404].includes((await planned(READING)).response.status));
      const learner = await signIn('learner-a');
      assert.ok(learner);
      const learning = await client.GET('/api/v1/learning-classes', {
        headers,
      });
      assert.equal(learning.data?.items[0]?.timezone, ZONE);
    } finally {
      await api?.close();
    }
  },
);
