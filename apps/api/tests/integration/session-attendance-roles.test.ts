import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { minutes, openTwoRoomClass } from './support/classroom-connect.js';
import { disposableRun } from './support/disposable-api.js';

const NORTH_SITE = 'f1000000-0000-4000-8000-000000000004';

void test(
  'whoever leads a session takes its attendance with their role alone',
  disposableRun,
  async (context) => {
    const school = await openTwoRoomClass('becomuna_test_attendance_roles', {
      deliveryMode: 'onsite',
      places: 5,
    });
    const { api, client, headers, as, ok, classId, staff } = school;
    type Person = (typeof school)['teacher'];
    try {
      const params = { path: { classId } };
      const joinStaff = async (
        person: Person,
        role:
          | 'teacher'
          | 'instructor'
          | 'facilitator'
          | 'assistant'
          | 'tutor'
          | 'grader',
      ) => {
        as(school.coordinator);
        ok(
          `place the ${role}`,
          await client.POST('/api/v1/classes/{classId}/staff-assignments', {
            headers,
            params,
            body: {
              personId: person.personId,
              assignmentId: randomUUID(),
              role,
              validFrom: minutes(-60),
            },
          }),
        );
      };
      // Each of them holds the same teaching role; their part in the class
      // decides. The relief teacher teaches elsewhere in the program.
      const parts = {
        instructor: await school.person('Ines'),
        facilitator: await school.person('Finn'),
        assistant: await school.person('Asa'),
        tutor: await school.person('Tuva'),
        grader: await school.person('Gil'),
      };
      for (const [part, person] of Object.entries(parts)) {
        await school.hire(person, 'teacher');
        await joinStaff(person, part as keyof typeof parts);
      }
      as(school.coordinator);
      const { occurrenceId } = await school.session('Evening', 0.05, 0.4, [
        school.north,
      ]);
      const opened = Date.now();
      await delay(3000);
      as(school.teacher);
      const path = { path: { occurrenceId } };
      const runId = randomUUID();
      ok(
        'open',
        await client.POST('/api/v1/class-sessions/{occurrenceId}/open', {
          headers,
          params: path,
          body: { runId },
        }),
      );
      const session = ok(
        'the session',
        await client.GET('/api/v1/class-sessions/{occurrenceId}/rooms', {
          headers,
          params: path,
        }),
      );
      const [first = '', second = ''] = session.learners.map(
        (learner) => learner.participantId ?? '',
      );
      assert.ok(first && second);

      // Nothing in this test gave anybody access to a learner's attendance.
      const grants = () =>
        api.database.read(
          `SELECT count(*) FROM individual_access_grants g JOIN permissions p ON p.id=g.permission_id
           JOIN class_enrollments ce ON ce.person_id=g.subject_id AND ce.class_id='${classId}'
           WHERE p.code IN ('write_attendance','read_attendance') AND g.grantee_id<>g.subject_id`,
        );
      assert.equal(grants(), '0');

      const mark = (
        participantId: string,
        expectedHead: string | null,
        revisionId: string,
        explanation?: string,
      ) =>
        client.POST('/api/v1/session-participants/{participantId}/attendance', {
          headers,
          params: { path: { participantId } },
          body: {
            revisionId,
            expectedHead,
            ...(explanation
              ? { state: 'absent', explanation }
              : { state: 'present' }),
          },
        });
      const history = () =>
        client.GET('/api/v1/class-sessions/{occurrenceId}/attendance', {
          headers,
          params: path,
        });
      const atSite = { ...headers, 'x-becomuna-site': NORTH_SITE };
      const day = new Intl.DateTimeFormat('en-CA', {
        timeZone: session.timezone,
      }).format(new Date(session.startsAt));
      const siteRoster = () =>
        client.GET(
          '/api/v1/operations/{operationId}/sites/{siteId}/session-attendance',
          {
            headers: atSite,
            params: {
              path: { operationId: staff.operationId, siteId: NORTH_SITE },
              query: { date: day },
            },
          },
        );
      const waiting = async () => {
        const work = ok(
          'work queue',
          await client.GET('/api/v1/me/work-items', {
            headers,
            params: {
              query: {
                limit: 50,
                today: day,
                startsAt: minutes(-12 * 60),
                endsAt: minutes(12 * 60),
              },
            },
          }),
        );
        return work.items
          .filter((item) => item.recordId === occurrenceId)
          .map((item) => [item.kind, item.count, item.total]);
      };

      let head: string | null = null;
      for (const person of [
        school.teacher,
        parts.instructor,
        parts.facilitator,
      ]) {
        await context.test(
          `${person.givenName} leads and records`,
          async () => {
            as(person);
            const next = randomUUID();
            ok('mark', await mark(first, head, next));
            head = next;
            assert.ok(ok('history', await history()).items.length > 0);
            const roster = ok('site roster', await siteRoster()).items;
            assert.deepEqual(
              roster.map((row) => [
                row.participantId,
                row.canRecord,
                row.revisionId,
              ]),
              [
                [first, true, head],
                [second, true, null],
              ].sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
            );
          },
        );
      }

      for (const person of [
        parts.assistant,
        parts.tutor,
        parts.grader,
        school.relief,
      ]) {
        await context.test(`${person.givenName} is refused`, async () => {
          as(person);
          assert.equal(
            (await mark(first, head, randomUUID())).response.status,
            404,
          );
          assert.equal(
            (await mark(second, null, randomUUID())).response.status,
            404,
          );
          assert.deepEqual((await history()).data?.items ?? [], []);
          assert.deepEqual((await siteRoster()).data?.items ?? [], []);
        });
      }

      await context.test(
        'the reason for an absence can be read by whoever keeps that attendance, not by the learner',
        async () => {
          const why = 'Her bus did not come.';
          as(school.teacher);
          const away = randomUUID();
          ok('absent', await mark(first, head, away, why));
          for (const person of [school.teacher, parts.instructor]) {
            as(person);
            assert.deepEqual(
              ok('history', await history())
                .items.filter((item) => item.isCurrent)
                .map((item) => [item.state, item.reason]),
              [['absent', why]],
            );
            assert.deepEqual(
              ok('site roster', await siteRoster())
                .items.filter((row) => row.participantId === first)
                .map((row) => [row.attendanceState, row.reason]),
              [['absent', why]],
            );
          }
          for (const person of [parts.assistant, school.relief]) {
            as(person);
            assert.doesNotMatch(
              JSON.stringify([
                (await history()).data,
                (await siteRoster()).data,
              ]),
              /Her bus/,
            );
          }
          const absent = session.learners.find(
            (learner) => learner.participantId === first,
          );
          as(
            school.learners.find(
              (learner) => learner.personId === absent?.personId,
            )!,
          );
          assert.doesNotMatch(
            JSON.stringify((await history()).data ?? null),
            /Her bus/,
          );
          as(school.teacher);
          head = randomUUID();
          ok('present after all', await mark(first, away, head));
          assert.ok(
            ok('history', await history()).items.some(
              (item) => !item.isCurrent && item.reason === why,
            ),
          );
        },
      );

      // Once it is over, the unmarked learner waits for those who can act.
      await delay(Math.max(0, opened + 25_500 - Date.now()));
      for (const person of [
        school.teacher,
        parts.instructor,
        parts.facilitator,
      ]) {
        as(person);
        assert.deepEqual(await waiting(), [['session-attendance', 1, 2]]);
      }
      for (const person of [
        parts.assistant,
        parts.tutor,
        parts.grader,
        school.relief,
      ]) {
        as(person);
        assert.deepEqual(await waiting(), []);
      }
      as(parts.instructor);
      ok('the last mark', await mark(second, null, randomUUID()));
      assert.deepEqual(await waiting(), []);
      as(school.teacher);
      assert.deepEqual(await waiting(), []);
      assert.equal(grants(), '0');
    } finally {
      await api.close();
    }
  },
);
