import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { openTwoRoomClass } from './support/classroom-connect.js';
import { disposableRun } from './support/disposable-api.js';

void test(
  'an instructor and a room facilitator run one session in two rooms',
  disposableRun,
  async () => {
    const school = await openTwoRoomClass('becomuna_test_connect_rooms');
    const { api, client, headers, as, ok, north, south } = school;
    const [ann = '', bo = ''] = school.enrollments;
    try {
      // The second site joined the program a moment ago.
      const { occurrenceId } = await school.session('First evening', 0.05, 60);
      const later = await school.session('Second evening', 24 * 60, 25 * 60);
      const path = { path: { occurrenceId } };
      const read = (id = occurrenceId) =>
        client.GET('/api/v1/class-sessions/{occurrenceId}/rooms', {
          headers,
          params: { path: { occurrenceId: id } },
        });
      const choices = () =>
        client.GET('/api/v1/class-sessions/{occurrenceId}/room-staff-choices', {
          headers,
          params: path,
        });
      const place = (body: {
        spaceId: string;
        personId: string;
        placementId?: string;
        replaces?: string;
        reason?: string;
        acceptBusy?: boolean;
        laterSessions?: boolean;
      }) =>
        client.POST('/api/v1/class-sessions/{occurrenceId}/room-staff', {
          headers,
          params: path,
          body: { placementId: randomUUID(), ...body },
        });
      const seat = (spaceId: string | null, classEnrollmentIds: string[]) =>
        client.PUT('/api/v1/class-sessions/{occurrenceId}/learner-rooms', {
          headers,
          params: path,
          body: { spaceId, classEnrollmentIds },
        });
      const report = (body: {
        spaceId: string | null;
        updateId?: string;
        connection?: 'connected' | 'unstable' | 'lost' | 'not_used';
        equipment?: 'working' | 'problem';
        needsHelp?: boolean;
        note?: string;
      }) =>
        client.POST('/api/v1/class-sessions/{occurrenceId}/room-updates', {
          headers,
          params: path,
          body: { updateId: randomUUID(), ...body },
        });
      const contact = () =>
        client.POST('/api/v1/class-sessions/{occurrenceId}/room-contact', {
          headers,
          params: path,
        });
      const mark = (
        participantId: string,
        state: 'present' | 'late' | 'absent',
        revisionId = randomUUID(),
        expectedHead: string | null = null,
      ) =>
        client.POST('/api/v1/session-participants/{participantId}/attendance', {
          headers,
          params: { path: { participantId } },
          body: { revisionId, expectedHead, state },
        });
      const mySessions = async () =>
        ok(
          'my sessions',
          await client.GET('/api/v1/facilitated-sessions', { headers }),
        ).items.map((item) => item.id);
      const { facilitator, teacher, coordinator, learners } = school;

      // Learners whose age is not known count as minors: a room then needs
      // somebody approved to supervise rooms.
      await school.addAda();
      const unknown = ok('choices', await choices());
      assert.deepEqual(
        unknown.items
          .filter((item) => item.personId === facilitator.personId)
          .map((item) => [item.name, item.busy, item.needsApproval]),
        [['Faye Rivers', false, true]],
      );
      const early = await place({
        spaceId: south,
        personId: facilitator.personId,
      });
      assert.equal(early.response.status, 422);
      assert.match(early.error?.message ?? '', /supervise rooms first/);
      await school.recordAdaAsAdult();

      const placementId = randomUUID();
      const request = {
        placementId,
        spaceId: south,
        personId: facilitator.personId,
        laterSessions: true,
      };
      assert.deepEqual(ok('place', await place(request)), {
        placementId,
        laterPlaced: 1,
        laterLeft: 0,
      });
      assert.equal((await place(request)).data?.laterPlaced, null);

      // The room holds one, so only one learner fits.
      assert.equal((await seat(south, [ann, bo])).response.status, 422);
      ok('north', await seat(north, [ann]));
      ok('south', await seat(south, [bo]));

      // Whoever only schedules sees the places taken, and no marks.
      const arranged = ok('arranging', await read());
      assert.equal(arranged.role, 'lead');
      assert.equal(arranged.teaches, false);
      assert.equal(arranged.canPlaceStaff, true);
      assert.deepEqual(
        arranged.rooms.map((room) => [room.expected, room.attendanceShown]),
        [
          [1, false],
          [1, false],
        ],
      );
      assert.ok(arranged.learners.every((learner) => !learner.canMark));
      assert.equal(arranged.learners.length + arranged.unnamedLearners, 3);

      // The facilitator finds the session and sees only their room.
      as(facilitator);
      assert.deepEqual(
        (await mySessions()).sort(),
        [occurrenceId, later.occurrenceId].sort(),
      );
      const own = ok('own room', await read());
      assert.equal(own.role, 'room');
      assert.equal(own.canPlaceStaff, false);
      assert.deepEqual(
        own.rooms.map((room) => [room.name, room.siteName, room.expected]),
        [['South room', 'South campus', 1]],
      );
      assert.deepEqual(
        own.learners.map((learner) => learner.name),
        ['Bo Rivers'],
      );
      assert.equal(own.rooms[0]?.connection, null);
      assert.equal((await choices()).response.status, 200);
      assert.deepEqual((await choices()).data?.items, []);
      assert.equal(
        (await place({ spaceId: north, personId: teacher.personId })).response
          .status,
        404,
      );
      assert.equal((await seat(null, [ann])).response.status, 404);
      ok('contact', await contact());
      const updateId = randomUUID();
      const lost = {
        updateId,
        spaceId: south,
        connection: 'lost' as const,
        needsHelp: true,
        note: 'The screen went dark.',
      };
      ok('report', await report(lost));
      ok('the same report', await report(lost));
      assert.equal(
        (await report({ spaceId: north, connection: 'connected' })).response
          .status,
        404,
      );
      assert.equal(
        (await report({ spaceId: null, note: 'To all' })).response.status,
        404,
      );

      // The instructor, not named "facilitator", opens the session.
      as(teacher);
      assert.ok((await mySessions()).includes(occurrenceId));
      await delay(3000);
      const runId = randomUUID();
      ok(
        'open',
        await client.POST('/api/v1/class-sessions/{occurrenceId}/open', {
          headers,
          params: path,
          body: { runId },
        }),
      );
      const all = ok('every room', await read());
      assert.equal(all.role, 'lead');
      assert.equal(all.running, true);
      const southRoom = all.rooms.find((room) => room.spaceId === south);
      assert.equal(southRoom?.connection?.state, 'lost');
      assert.equal(southRoom?.connection?.reportedBy, 'Faye Rivers');
      assert.equal(southRoom?.connection?.old, false);
      assert.ok(southRoom?.helpAskedAt);
      assert.equal(southRoom?.staff[0]?.recentlySeen, true);
      assert.equal(all.updates.length, 1);
      ok(
        'answer the room',
        await report({
          spaceId: south,
          needsHelp: false,
          note: 'Someone is coming.',
        }),
      );
      ok('tell everyone', await report({ spaceId: null, note: 'Break at 7.' }));
      const participant = (enrollment: string) =>
        all.learners.find((item) => item.classEnrollmentId === enrollment)
          ?.participantId ?? '';

      // Each room takes its own attendance; the instructor can take any.
      ok('north attendance', await mark(participant(ann), 'present'));
      const releaseId = randomUUID();
      ok(
        'release',
        await client.POST('/api/v1/class-runs/{runId}/activities', {
          headers,
          params: { path: { runId } },
          body: {
            releaseId,
            eventId: randomUUID(),
            requestId: randomUUID(),
            prompt: {
              title: 'Check in',
              body: 'How was it?',
              kind: 'poll',
              options: ['Good', 'Hard'],
            },
          },
        }),
      );
      as(facilitator);
      const revisionId = randomUUID();
      ok('south attendance', await mark(participant(bo), 'late', revisionId));
      ok(
        'the same mark again',
        await mark(participant(bo), 'late', revisionId),
      );
      assert.equal(
        (await mark(participant(ann), 'absent')).response.status,
        404,
      );
      const assisted = (participantId: string) =>
        client.POST('/api/v1/activity-releases/{releaseId}/responses', {
          headers,
          params: { path: { releaseId } },
          body: {
            participantId,
            responseId: randomUUID(),
            submissionId: randomUUID(),
            assisted: true,
            response: { answer: 'Hard' },
          },
        });
      ok('answer for the room', await assisted(participant(bo)));
      assert.equal((await assisted(participant(ann))).response.status, 404);
      const seen = ok('own room again', await read());
      assert.deepEqual(
        seen.updates.map((item) => [item.by, item.note]),
        [
          ['Tess Rivers', 'Break at 7.'],
          ['Tess Rivers', 'Someone is coming.'],
          ['Faye Rivers', 'The screen went dark.'],
        ],
      );
      assert.equal(seen.rooms[0]?.helpAskedAt, null);
      assert.equal(seen.rooms[0]?.marked, 1);
      assert.deepEqual(seen.activities[0]?.places, [
        { spaceId: south, expected: 1, answered: 1, counts: [0, 1] },
      ]);

      // Somebody else takes the room over while the session runs.
      as(coordinator);
      const takeOver = {
        spaceId: south,
        personId: school.relief.personId,
        replaces: placementId,
        laterSessions: true,
      };
      assert.equal((await place(takeOver)).response.status, 422);
      ok('replace', await place({ ...takeOver, reason: 'Faye went home.' }));
      as(facilitator);
      assert.equal((await read()).response.status, 404);
      assert.equal(
        (await mark(participant(bo), 'present', randomUUID(), revisionId))
          .response.status,
        404,
      );
      assert.equal((await contact()).response.status, 404);
      assert.ok(!(await mySessions()).includes(occurrenceId));
      as(school.relief);
      ok(
        'the next person corrects the mark',
        await mark(participant(bo), 'present', randomUUID(), revisionId),
      );
      const next = ok('next session', await read(later.occurrenceId));
      assert.equal(next.rooms[0]?.staff[0]?.isActor, true);
      assert.deepEqual(
        next.learners.map((learner) => [learner.name, learner.spaceId]),
        [['Bo Rivers', south]],
      );
      const notices = api.database.read(
        `SELECT string_agg(payload->>'change',',' ORDER BY created_at)
         FROM notifications WHERE payload->>'event'='session.staff.changed'`,
      );
      assert.equal(notices, 'room,room_ended,room');

      as(coordinator);
      const placement = next.rooms[0]?.staff[0]?.id ?? '';
      const end = (id: string, inSession: string) =>
        client.POST(
          '/api/v1/class-sessions/{occurrenceId}/room-staff/{placementId}/end',
          {
            headers,
            params: { path: { occurrenceId: inSession, placementId: id } },
            body: { reason: 'Not needed.' },
          },
        );
      assert.equal((await end(placement, occurrenceId)).response.status, 404);
      ok('end', await end(placement, later.occurrenceId));

      // Afterwards the teacher compares the rooms. A grade counts only for a
      // learner whose grades they may open.
      const measures = () =>
        client.GET('/api/v1/classes/{classId}/room-measures', {
          headers,
          params: { path: { classId: school.classId } },
        });
      await school.letTeacherGrade(bo);
      as(teacher);
      assert.equal(ok('nothing finished', await measures()).sessions, 0);
      ok(
        'finish',
        await client.POST('/api/v1/class-sessions/{occurrenceId}/finish', {
          headers,
          params: path,
          body: { runId, eventId: randomUUID(), requestId: randomUUID() },
        }),
      );
      const { itemId } = ok(
        'graded work',
        await client.POST('/api/v1/classes/{classId}/gradebook-items', {
          headers,
          params: { path: { classId: school.classId } },
          body: {
            title: 'Listening exercise',
            category: 'offline_work',
            maxPoints: '50',
            countsAt: new Date(Date.now() - 3_600_000).toISOString(),
            idempotencyKey: 'listening-exercise',
          },
        }),
      );
      const { response: graded } = await client.POST(
        '/api/v1/classes/{classId}/gradebook-items/{itemId}/results',
        {
          headers,
          params: { path: { classId: school.classId, itemId } },
          body: {
            classEnrollmentId: bo,
            expectedHead: 0,
            idempotencyKey: 'listening-exercise-bo',
            disposition: 'scored',
            points: '40',
          },
        },
      );
      assert.equal(graded.status, 200);
      const compared = ok('measures', await measures());
      assert.equal(compared.sessions, 1);
      assert.ok(compared.complete && compared.gradesShown);
      const summary = (item: (typeof compared)['overall']) => [
        item.learners,
        item.expected,
        item.marked,
        item.present,
        item.asked,
        item.answered,
        item.graded,
        item.averagePercent,
      ];
      const inRoom = (spaceId: string) => {
        const room = compared.rooms.find((item) => item.spaceId === spaceId);
        assert.ok(room);
        return [
          ...summary(room),
          room.connectionTrouble,
          room.equipmentTrouble,
          room.helpCalls,
        ];
      };
      assert.deepEqual(inRoom(north), [1, 1, 1, 1, 1, 0, 0, null, 0, 0, 0]);
      assert.deepEqual(inRoom(south).slice(0, 9), [1, 1, 1, 1, 1, 1, 1, 80, 1]);
      assert.equal(inRoom(south)[10], 1);
      // Ada was expected too, and nobody said where she takes part.
      assert.deepEqual(summary(compared.overall), [3, 3, 2, 2, 2, 1, 1, 80]);
      assert.deepEqual(
        compared.rooms
          .filter((item) => item.place === 'unknown')
          .map((item) => [item.learners, item.marked]),
        [[1, 0]],
      );
      as(coordinator);
      assert.equal((await measures()).response.status, 404);
      as(school.relief);
      assert.equal((await measures()).response.status, 404);

      // Learners and people from elsewhere see none of it.
      const learner = learners[0];
      assert.ok(learner);
      as(learner);
      assert.equal((await read()).response.status, 404);
      assert.equal((await measures()).response.status, 404);
      assert.deepEqual((await choices()).data?.items ?? [], []);
      assert.equal(
        (await report({ spaceId: south, note: 'Hello' })).response.status,
        404,
      );
      await api.signIn('outsider');
      assert.ok([403, 404].includes((await read()).response.status));
      as({});
      assert.equal((await choices()).response.status, 401);
    } finally {
      await api.close();
    }
  },
);
