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
const WRITING = 'f1000000-0000-4000-8000-000000000030';
const ELSEWHERE = 'f1000000-0000-4000-8000-000000000032';
const ZONE = 'America/Los_Angeles';
const weekdays = [1, 2, 3, 4, 5, 6, 7];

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
const clock = (at: string | null | undefined) =>
  new Intl.DateTimeFormat('en-GB', {
    timeZone: ZONE,
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(at ?? 0));

// Clock changes, each reason a date cannot be used and repeats in another order
// are proven in scenarios/class_session_patterns.sql.
void test(
  'staff preview a weekly pattern and create its sessions once',
  disposableRun,
  async () => {
    let api: DisposableApi | undefined;
    try {
      api = await startDisposableApi({
        database: 'becomuna_test_class_session_patterns',
      });
      const { client, signIn } = api;
      const headers = contextHeaders(ORGANIZATION, OPERATION);
      const times = {
        firstDate: schoolDay(10),
        lastDate: schoolDay(14),
        startTime: '06:00',
        endTime: '07:30',
        timezone: ZONE,
      };
      const preview = (classId: string, query: Partial<typeof times> = {}) =>
        client.GET('/api/v1/classes/{classId}/session-pattern-check', {
          headers,
          params: {
            path: { classId },
            query: { weekdays: weekdays.join(','), ...times, ...query },
          },
        });
      const create = (
        classId: string,
        patternId: string,
        body: Partial<typeof times> & {
          skipDates?: string[];
          acceptedClashes?: string[];
        } = {},
      ) =>
        client.PUT('/api/v1/classes/{classId}/session-patterns/{patternId}', {
          headers,
          params: { path: { classId, patternId } },
          body: {
            calendarId: CALENDAR,
            title: 'Morning writing',
            weekdays,
            ...times,
            ...body,
          },
        });
      const planned = async () => {
        const read = await client.GET('/api/v1/classes/{classId}/schedule', {
          headers,
          params: { path: { classId: WRITING }, query: { limit: 99 } },
        });
        assert.equal(read.response.status, 200, JSON.stringify(read.error));
        return (read.data?.items ?? []).filter(
          (item) => item.title === 'Morning writing',
        );
      };

      await signIn('staff-a');
      const closure = await client.PUT('/api/v1/school-closures/{closureId}', {
        headers,
        params: { path: { closureId: randomUUID() } },
        body: {
          operationId: OPERATION,
          name: 'Founders day',
          kind: 'holiday',
          startsOn: schoolDay(12),
          endsOn: schoolDay(12),
          timezone: ZONE,
        },
      });
      assert.equal(closure.response.status, 200, JSON.stringify(closure.error));

      const shown = await preview(WRITING);
      assert.equal(shown.response.status, 200, JSON.stringify(shown.error));
      assert.deepEqual(
        shown.data?.items.map((item) => [
          item.date,
          clock(item.startsAt),
          item.problem,
          item.clashes.map((clash) => clash.title),
        ]),
        [10, 11, 12, 13, 14].map((offset) => [
          schoolDay(offset),
          '06:00',
          null,
          offset === 12 ? ['Founders day'] : [],
        ]),
      );

      // All or none: the closed day was not accepted.
      const patternId = randomUUID();
      const unasked = await create(WRITING, patternId);
      assert.equal(unasked.response.status, 409);
      assert.equal(unasked.error?.code, 'schedule_clash');
      assert.equal((await planned()).length, 0);

      const skipDates = [schoolDay(12), schoolDay(14)];
      const created = await create(WRITING, patternId, { skipDates });
      assert.equal(created.response.status, 200, JSON.stringify(created.error));
      assert.deepEqual(created.data, {
        patternId,
        sessions: 3,
        repeated: false,
      });
      const repeated = await create(WRITING, patternId, { skipDates });
      assert.deepEqual(repeated.data, {
        patternId,
        sessions: 3,
        repeated: true,
      });
      const sessions = await planned();
      assert.equal(sessions.length, 3);
      assert.ok(sessions.every((item) => clock(item.startsAt) === '06:00'));
      assert.equal((await create(WRITING, patternId)).response.status, 409);
      // The same dates under another request are taken.
      const again = await create(WRITING, randomUUID(), { skipDates });
      assert.equal(again.response.status, 422);
      assert.equal(
        (await preview(WRITING)).data?.items[0]?.problem,
        'already_scheduled',
      );
      // Closed, seen and accepted.
      const accepted = await create(WRITING, randomUUID(), {
        firstDate: schoolDay(12),
        lastDate: schoolDay(12),
        acceptedClashes:
          shown.data?.items[2]?.clashes.map((clash) => clash.key) ?? [],
      });
      assert.equal(accepted.data?.sessions, 1, JSON.stringify(accepted.error));

      assert.equal(
        (await preview(WRITING, { timezone: 'Mars/Base' })).response.status,
        422,
      );
      assert.equal((await preview(ELSEWHERE)).response.status, 404);
      assert.ok(
        [403, 404].includes(
          (await create(ELSEWHERE, randomUUID())).response.status,
        ),
      );

      // Teaching the class is not placing its sessions.
      for (const person of ['teacher-a', 'outsider']) {
        await signIn(person);
        assert.ok(
          [403, 404].includes((await preview(WRITING)).response.status),
        );
        assert.ok(
          [403, 404].includes(
            (await create(WRITING, randomUUID())).response.status,
          ),
        );
      }
    } finally {
      await api?.close();
    }
  },
);
