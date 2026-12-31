import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { minutes, openTwoRoomClass } from './support/classroom-connect.js';
import { disposableRun } from './support/disposable-api.js';

void test(
  'a substitute teaches one session, and the teacher takes it back while it runs',
  disposableRun,
  async () => {
    const school = await openTwoRoomClass('becomuna_test_substitutes');
    const { api, client, headers, as, ok, teacher, relief, coordinator } =
      school;
    const [ann = ''] = school.enrollments;
    try {
      const { occurrenceId } = await school.session('Tonight', 0.05, 60);
      const later = await school.session('Tomorrow', 24 * 60, 25 * 60);
      const params = { path: { occurrenceId } };
      const staff = () =>
        client.GET('/api/v1/class-sessions/{occurrenceId}/teaching-staff', {
          headers,
          params,
        });
      const choices = () =>
        client.GET('/api/v1/class-sessions/{occurrenceId}/substitute-choices', {
          headers,
          params,
        });
      const replace = (
        outgoingId: string,
        incomingId: string,
        reason = 'Away tonight.',
        substitutionId = randomUUID(),
      ) =>
        client.POST('/api/v1/class-sessions/{occurrenceId}/substitutions', {
          headers,
          params,
          body: { substitutionId, outgoingId, incomingId, reason },
        });
      const mySessions = async () =>
        ok(
          'my sessions',
          await client.GET('/api/v1/facilitated-sessions', { headers }),
        ).items.map((item) => item.id);
      const names = async () =>
        ok('teaching staff', await staff()).items.map((item) => [
          item.name,
          item.inPlaceOf,
          item.canReplace,
        ]);

      // The teacher sees who teaches, and leaves arranging to the program.
      as(teacher);
      assert.deepEqual(await names(), [['Tess Rivers', null, false]]);
      assert.deepEqual(ok('no choices', await choices()).items, []);
      assert.equal(
        (await replace(teacher.personId, relief.personId)).response.status,
        404,
      );
      const learner = school.learners[0];
      assert.ok(learner);
      as(learner);
      assert.deepEqual((await staff()).data?.items ?? [], []);

      as(coordinator);
      assert.deepEqual(await names(), [['Tess Rivers', null, true]]);
      const offered = ok('choices', await choices());
      assert.ok(offered.complete);
      assert.deepEqual(
        offered.items
          .filter((item) => item.name.endsWith('Rivers'))
          .map((item) => [item.name, item.busy]),
        [['Remy Rivers', false]],
      );
      // Running rooms is not teaching.
      assert.equal(
        (await replace(teacher.personId, school.facilitator.personId)).response
          .status,
        422,
      );
      const id = randomUUID();
      ok(
        'substitute',
        await replace(teacher.personId, relief.personId, 'Away tonight.', id),
      );
      ok(
        'the same request',
        await replace(teacher.personId, relief.personId, 'Away tonight.', id),
      );
      assert.equal(
        (await replace(teacher.personId, relief.personId)).response.status,
        409,
      );
      assert.deepEqual(await names(), [['Remy Rivers', 'Tess Rivers', true]]);

      as(teacher);
      assert.deepEqual(await mySessions(), [later.occurrenceId]);
      as(relief);
      assert.deepEqual(await mySessions(), [occurrenceId]);
      // This session and not the class.
      assert.equal(
        (
          await client.GET('/api/v1/class-sessions/{occurrenceId}/rooms', {
            headers,
            params: { path: { occurrenceId: later.occurrenceId } },
          })
        ).response.status,
        404,
      );
      await delay(3000);
      const runId = randomUUID();
      ok(
        'open',
        await client.POST('/api/v1/class-sessions/{occurrenceId}/open', {
          headers,
          params,
          body: { runId },
        }),
      );
      const people = ok(
        'rooms',
        await client.GET('/api/v1/class-sessions/{occurrenceId}/rooms', {
          headers,
          params,
        }),
      );
      const participantId =
        people.learners.find((item) => item.classEnrollmentId === ann)
          ?.participantId ?? '';
      const revisionId = randomUUID();
      const mark = (expectedHead: string | null, id = randomUUID()) =>
        client.POST('/api/v1/session-participants/{participantId}/attendance', {
          headers,
          params: { path: { participantId } },
          body: { revisionId: id, expectedHead, state: 'present' },
        });
      ok('attendance', await mark(null, revisionId));

      // The teacher arrives after all; the same run carries on.
      as(coordinator);
      ok('back', await replace(relief.personId, teacher.personId, 'Arrived.'));
      assert.deepEqual(await names(), [['Tess Rivers', null, true]]);
      as(relief);
      assert.equal((await mark(revisionId)).response.status, 404);
      as(teacher);
      ok('correct a mark', await mark(revisionId));
      ok(
        'finish',
        await client.POST('/api/v1/class-sessions/{occurrenceId}/finish', {
          headers,
          params,
          body: { runId, eventId: randomUUID(), requestId: randomUUID() },
        }),
      );
      as(coordinator);
      const ended = await replace(teacher.personId, relief.personId);
      assert.equal(ended.response.status, 422);
      assert.match(ended.error?.message ?? '', /has ended/);
      assert.equal(
        api.database.read(
          `SELECT string_agg(payload->>'change',',' ORDER BY created_at,payload->>'change')
           FROM notifications WHERE payload->>'event'='session.staff.changed'`,
        ),
        'replaced,substitute,replaced,substitute',
      );

      // A session with a substitute can still move.
      as(coordinator);
      const laterPath = { path: { occurrenceId: later.occurrenceId } };
      ok(
        'substitute tomorrow',
        await client.POST(
          '/api/v1/class-sessions/{occurrenceId}/substitutions',
          {
            headers,
            params: laterPath,
            body: {
              substitutionId: randomUUID(),
              outgoingId: teacher.personId,
              incomingId: relief.personId,
              reason: 'Away tomorrow.',
            },
          },
        ),
      );
      const { startsAt, endsAt } = ok(
        'tomorrow',
        await client.GET('/api/v1/class-sessions/{occurrenceId}/rooms', {
          headers,
          params: laterPath,
        }),
      );
      const hourLater = (value: string) =>
        new Date(Date.parse(value) + 3_600_000).toISOString();
      ok(
        'move tomorrow',
        await client.POST('/api/v1/class-sessions/{occurrenceId}/reschedule', {
          headers,
          params: laterPath,
          body: {
            expectedStart: startsAt,
            expectedEnd: endsAt,
            startsAt: hourLater(startsAt),
            endsAt: hourLater(endsAt),
          },
        }),
      );

      // A class takes place without the internet; nobody can open it.
      const missed = await school.session('Offline', 0.05, 0.1);
      await delay(7000);
      // Ada joins afterwards, so she was not in it.
      await school.addAda();
      as(coordinator);
      const missedPath = { path: { occurrenceId: missed.occurrenceId } };
      const planned = ok(
        'the offline session',
        await client.GET('/api/v1/class-sessions/{occurrenceId}/rooms', {
          headers,
          params: missedPath,
        }),
      );
      const record = { startedAt: planned.startsAt, endedAt: planned.endsAt };
      const held = (
        body: Partial<{ runId: string; startedAt: string; endedAt: string }>,
      ) =>
        client.POST('/api/v1/class-sessions/{occurrenceId}/held-record', {
          headers,
          params: missedPath,
          body: {
            runId: randomUUID(),
            ...record,
            reason: 'The internet was down.',
            ...body,
          },
        });
      assert.equal((await held({})).response.status, 404);
      as(teacher);
      assert.equal(
        (await held({ startedAt: minutes(-3 * 60) })).response.status,
        422,
      );
      const runOnce = { runId: randomUUID() };
      ok('held', await held(runOnce));
      ok('held again', await held(runOnce));
      assert.equal((await held({})).response.status, 422);
      const recorded = ok(
        'the recorded session',
        await client.GET('/api/v1/class-sessions/{occurrenceId}/rooms', {
          headers,
          params: missedPath,
        }),
      );
      assert.equal(recorded.state, 'completed');
      assert.equal(recorded.attendanceOpen, true);
      assert.deepEqual(
        recorded.learners
          .filter((item) => item.participantId)
          .map((item) => item.classEnrollmentId)
          .sort(),
        [...school.enrollments].sort(),
      );
      const wasThere =
        recorded.learners.find((item) => item.classEnrollmentId === ann)
          ?.participantId ?? '';
      ok(
        'attendance afterwards',
        await client.POST(
          '/api/v1/session-participants/{participantId}/attendance',
          {
            headers,
            params: { path: { participantId: wasThere } },
            body: {
              revisionId: randomUUID(),
              expectedHead: null,
              state: 'present',
            },
          },
        ),
      );

      await api.signIn('outsider');
      assert.ok([403, 404].includes((await staff()).response.status));
      assert.ok([403, 404].includes((await choices()).response.status));
    } finally {
      await api.close();
    }
  },
);
