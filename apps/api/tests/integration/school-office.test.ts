import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { contextHeaders, grantAndAcceptRoles } from './support/builders.js';
import {
  disposableRun,
  startDisposableApi,
  type DisposableApi,
} from './support/disposable-api.js';

const DATABASE = 'becomuna_test_school_office';
const organizationId = 'f1000000-0000-4000-8000-000000000001';
const operationId = 'f1000000-0000-4000-8000-000000000006';
const enrollmentId = 'f1000000-0000-4000-8000-000000000033';
const otherSchoolEnrollmentId = 'f1000000-0000-4000-8000-000000000034';
const learnerId = 'f1000000-0000-4000-8000-000000000020';
const teacherId = 'f1000000-0000-4000-8000-000000000021';
const guardianId = 'f1000000-0000-4000-8000-000000000022';

/** The calendar day at the school, some days before today. */
function schoolDay(daysAgo: number): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Los_Angeles',
  }).format(Date.now() - daysAgo * 86_400_000);
}

// A past room arrival, an adult student and each absence threshold are proven in
// scenarios/school_office_front_desk.sql; no caller can stage them.
void test(
  'The front desk signs students in and out, follows up absences and sees who is missing too much',
  disposableRun,
  async () => {
    let api: DisposableApi | undefined;
    try {
      api = await startDisposableApi({ database: DATABASE });
      const { client, signIn, selectOrganization, database } = api;
      const headers = contextHeaders(organizationId, operationId);
      const signInDesk = async () => {
        await signIn('teacher-a');
        selectOrganization(organizationId);
      };
      await grantAndAcceptRoles(api, {
        organizationId,
        operationId,
        grantor: 'staff-a',
        grantee: 'teacher-a',
        personId: teacherId,
        grants: [
          {
            assignmentId: randomUUID(),
            roleCode: 'registrar',
            scopeKind: 'operation',
            scopeId: operationId,
          },
        ],
      });
      await signIn('staff-a');
      const authorityId = randomUUID();
      const authority = await client.POST(
        '/api/v1/organizations/{organizationId}/guardian-authorities',
        {
          headers: { ...headers, 'idempotency-key': authorityId },
          params: { path: { organizationId } },
          body: {
            authorityId,
            guardianId,
            dependentId: learnerId,
            scope: { attendance: true, custody: true, enrollment: true },
          },
        },
      );
      assert.equal(authority.response.status, 201);
      await signIn('guardian-a');
      const collector = await client.POST('/api/v1/me/pickup-collectors', {
        body: {
          learnerId,
          self: false,
          givenName: 'Rosa',
          familyName: 'Lopez',
          relationship: 'Grandmother',
          idempotencyKey: randomUUID(),
        },
      });
      assert.equal(collector.response.status, 200);
      const authorizationId = collector.data?.authorizationId ?? '';

      const day = schoolDay(1);
      /** Mid-morning at the school, so no run crosses into another day. */
      const at = (minutes: number) =>
        new Date(
          Date.parse(`${day}T18:00:00Z`) + minutes * 60_000,
        ).toISOString();

      const summary = (date?: string) =>
        client.GET('/api/v1/school-office/summary', {
          headers,
          params: { query: { operationId, ...(date ? { date } : {}) } },
        });
      const students = (
        query: {
          view?: 'all' | 'follow_up' | 'here' | 'left' | 'away';
          search?: string;
        } = {},
      ) =>
        client.GET('/api/v1/school-office/students', {
          headers,
          params: { query: { operationId, date: day, ...query } },
        });
      const student = (id = enrollmentId) =>
        client.GET('/api/v1/school-office/students/{enrollmentId}', {
          headers,
          params: {
            path: { enrollmentId: id },
            query: { operationId, date: day },
          },
        });
      type Entry = Parameters<typeof enter>[0];
      const enter = (body: {
        kind: 'arrival' | 'departure';
        occurredAt: string;
        reason?: 'appointment' | 'transport' | 'illness';
        authorizationId?: string;
        codeId?: string;
        excused?: boolean;
        enrollmentId?: string;
        idempotencyKey?: string;
      }) =>
        client.POST('/api/v1/school-office/entries', {
          headers,
          body: {
            enrollmentId,
            reason: 'transport',
            excused: false,
            idempotencyKey: randomUUID(),
            ...body,
          },
        });
      const refused = async (body: Entry, status: number, message?: RegExp) => {
        const result = await enter(body);
        assert.equal(
          result.response.status,
          status,
          JSON.stringify(result.error ?? result.data),
        );
        if (message) assert.match(result.error?.message ?? '', message);
      };
      const remove = (entryId: string, reason = 'Wrong student') =>
        client.POST('/api/v1/school-office/entries/{entryId}/void', {
          headers,
          params: { path: { entryId } },
          body: { reason },
        });
      const contact = (body: {
        guardianId?: string;
        note?: string;
        date?: string;
        outcome?: 'no_answer' | 'reached';
        idempotencyKey?: string;
      }) =>
        client.POST('/api/v1/school-office/absence-contacts', {
          headers,
          body: {
            enrollmentId,
            date: day,
            method: 'phone',
            outcome: 'no_answer',
            idempotencyKey: randomUUID(),
            ...body,
          },
        });
      const concerns = () =>
        client.GET('/api/v1/school-office/attendance-concerns', {
          headers,
          params: { query: { operationId } },
        });
      const mark = async (
        date: string,
        state: 'absent' | 'excused' | 'late',
        priorAttendanceId?: string,
        extra: { codeId?: string; idempotencyKey?: string } = {},
      ) =>
        client.POST('/api/v1/daily-attendance', {
          headers,
          body: {
            enrollmentId,
            attendanceDate: date,
            state,
            presenceIds: [],
            idempotencyKey: randomUUID(),
            ...(priorAttendanceId ? { priorAttendanceId } : {}),
            ...extra,
          },
        });
      const codes = () =>
        client.GET('/api/v1/school-office/attendance-codes', {
          headers,
          params: { query: { operationId } },
        });
      const addCode = (
        code: string,
        state: 'absent' | 'late' | 'partial',
        excused: boolean,
        idempotencyKey: string = randomUUID(),
      ) =>
        client.POST('/api/v1/school-office/attendance-codes', {
          headers,
          body: {
            operationId,
            code,
            name: `Code ${code}`,
            state,
            excused,
            idempotencyKey,
          },
        });
      const retireCode = (codeId: string) =>
        client.POST('/api/v1/school-office/attendance-codes/{codeId}/retire', {
          headers,
          params: { path: { codeId } },
        });
      /** What official attendance shows for a day's current record. */
      const official = async (date: string) => {
        const list = await client.GET('/api/v1/daily-attendance', {
          headers,
          params: { query: { operationId, limit: 50 } },
        });
        const row = list.data?.items.find(
          (item) => item.attendanceDate === date && item.isCurrent,
        );
        return [row?.state, row?.excused, row?.code];
      };
      const attendanceState = () =>
        database.read(
          `SELECT id || '|' || state FROM daily_attendance
            WHERE enrollment_id='${enrollmentId}' AND attendance_date='${day}' AND is_current`,
        );

      // Families, finance staff and strangers have no front desk.
      for (const subject of ['guardian-a', 'finance-a', 'outsider']) {
        await signIn(subject);
        for (const answer of [
          await summary(),
          await students(),
          await student(),
          await concerns(),
          await enter({ kind: 'arrival', occurredAt: at(0) }),
          await contact({ guardianId }),
          await remove(randomUUID()),
          await codes(),
          await addCode('X', 'late', false),
          await retireCode(randomUUID()),
        ]) {
          assert.ok(
            [403, 404].includes(answer.response.status),
            `${subject} ${answer.response.url} ${answer.response.status}`,
          );
        }
      }

      await signInDesk();
      const today = await summary();
      assert.equal(today.response.status, 200, JSON.stringify(today.error));
      assert.match(
        today.response.headers.get('cache-control') ?? '',
        /no-store/,
      );
      assert.equal(today.data?.date, schoolDay(0));
      assert.equal(today.data?.timezone, 'America/Los_Angeles');
      assert.equal(today.data?.enrolled, 1);
      assert.equal((await summary(schoolDay(-2))).response.status, 422);

      // Marked absent, so the family needs a call.
      const absent = await mark(day, 'absent');
      assert.ok(absent.response.ok, JSON.stringify(absent.error));
      assert.equal((await mark(day, 'late')).response.status, 422);
      assert.equal((await summary(day)).data?.followUp, 1);
      const waiting = await students({ view: 'follow_up' });
      assert.deepEqual(
        waiting.data?.items.map((row) => [
          row.givenName,
          row.status,
          row.needsFollowUp,
          row.contactAttempts,
        ]),
        [['Ada', 'absent', true, 0]],
      );
      const card = await student();
      assert.equal(card.response.status, 200, JSON.stringify(card.error));
      assert.equal(card.data?.leavesAlone, false);
      assert.equal(card.data?.releaseStopped, false);
      assert.deepEqual(
        card.data?.guardians.map((row) => [row.personId, row.givenName]),
        [[guardianId, 'Ruth']],
      );
      assert.deepEqual(
        card.data?.collectors.map((row) => [
          row.authorizationId,
          row.givenName,
          row.relationship,
        ]),
        [[authorizationId, 'Rosa', 'Grandmother']],
      );
      // Another school's student is out of reach.
      assert.ok(
        [403, 404].includes(
          (await student(otherSchoolEnrollmentId)).response.status,
        ),
      );
      const elsewhere = await enter({
        kind: 'arrival',
        occurredAt: at(0),
        enrollmentId: otherSchoolEnrollmentId,
      });
      assert.ok([403, 404].includes(elsewhere.response.status));

      // An unanswered call leaves the student on the list; an answered one
      // does not.
      const callKey = randomUUID();
      const call = await contact({ guardianId, idempotencyKey: callKey });
      assert.equal(call.response.status, 200, JSON.stringify(call.error));
      assert.deepEqual(
        (await contact({ guardianId, idempotencyKey: callKey })).data,
        call.data,
      );
      assert.equal(
        (
          await contact({
            guardianId,
            idempotencyKey: callKey,
            outcome: 'reached',
          })
        ).response.status,
        409,
      );
      assert.equal((await contact({})).response.status, 422);
      assert.equal(
        (await contact({ guardianId: teacherId })).response.status,
        422,
      );
      assert.equal(
        (await students({ view: 'follow_up' })).data?.items[0]?.contactAttempts,
        1,
      );
      const spoke = await contact({
        outcome: 'reached',
        note: 'Her uncle said she is on the late bus',
      });
      assert.equal(spoke.response.status, 200, JSON.stringify(spoke.error));
      assert.deepEqual((await students({ view: 'follow_up' })).data?.items, []);
      assert.equal((await students({ view: 'away' })).data?.items.length, 1);

      // Signing in late corrects the absence, once.
      const arrivalKey = randomUUID();
      const arrival = {
        kind: 'arrival' as const,
        occurredAt: at(0),
        idempotencyKey: arrivalKey,
      };
      const [arrived, repeated] = await Promise.all([
        enter(arrival),
        enter(arrival),
      ]);
      assert.equal(arrived.response.status, 200, JSON.stringify(arrived.error));
      assert.equal(arrived.data?.attendanceState, 'late');
      assert.deepEqual(repeated.data, arrived.data);
      await refused({ ...arrival, occurredAt: at(1) }, 409);
      await refused(
        { kind: 'arrival', occurredAt: at(5) },
        422,
        /already signed in/,
      );
      await refused(
        { kind: 'arrival', occurredAt: '2020-01-02T18:00:00Z' },
        422,
        /last 7 days/,
      );
      assert.match(attendanceState(), /\|late$/);
      // The desk's record is evidence, so attendance staff can record late too.
      const relate = await mark(day, 'late', attendanceState().split('|')[0]);
      assert.ok(relate.response.ok, JSON.stringify(relate.error));

      // Leaving early needs someone the guardian named.
      const leaving = {
        kind: 'departure' as const,
        occurredAt: at(60),
        reason: 'appointment' as const,
      };
      await refused(leaving, 422, /Choose who is collecting/);
      await refused(
        { ...leaving, authorizationId: randomUUID() },
        422,
        /Do not release/,
      );
      await refused(
        { ...leaving, occurredAt: at(-1), authorizationId },
        422,
        /after the last/,
      );
      // A custody hold stops every release and never says why.
      const hold = await client.POST('/api/v1/student-custody-holds', {
        headers,
        body: {
          operationId,
          personId: learnerId,
          reason: 'Court order pending',
          validFrom: '2026-01-01T00:00:00.000Z',
          idempotencyKey: randomUUID(),
        },
      });
      assert.equal(hold.response.status, 200, JSON.stringify(hold.error));
      const held = await student();
      assert.equal(held.data?.releaseStopped, true);
      assert.deepEqual(held.data?.collectors, []);
      assert.doesNotMatch(JSON.stringify(held.data), /Court order/);
      await refused({ ...leaving, authorizationId }, 422, /Do not release/);
      const custodyHoldId = hold.data?.custodyHoldId ?? '';
      const asked = await client.POST(
        '/api/v1/student-custody-holds/{custodyHoldId}/releases',
        {
          headers,
          params: { path: { custodyHoldId } },
          body: {
            operationId,
            basis: 'court_order',
            evidence: 'Order 12 seen on Monday',
            idempotencyKey: randomUUID(),
          },
        },
      );
      assert.equal(asked.response.status, 200, JSON.stringify(asked.error));
      await signIn('staff-a');
      const lifted = await client.POST(
        '/api/v1/student-custody-holds/{custodyHoldId}/releases/{releaseId}/decision',
        {
          headers,
          params: {
            path: { custodyHoldId, releaseId: asked.data?.releaseId ?? '' },
          },
          body: {
            operationId,
            decision: 'approved',
            note: 'I read the court order',
          },
        },
      );
      assert.equal(lifted.response.status, 200, JSON.stringify(lifted.error));

      await signInDesk();
      const left = await enter({ ...leaving, authorizationId });
      assert.equal(left.response.status, 200, JSON.stringify(left.error));
      assert.equal(left.data?.attendanceState, 'partial');
      assert.deepEqual(
        (await student()).data?.entries.map((row) => [
          row.kind,
          row.occurredAt,
          row.collectorName,
          row.recordedByName,
        ]),
        [
          ['arrival', at(0), null, 'Grace Teacher'],
          ['departure', at(60), 'Rosa Lopez', 'Grace Teacher'],
        ],
      );
      // The unexcused arrival makes the whole day's lateness unexcused.
      assert.deepEqual(await official(day), ['partial', false, null]);
      const gone = await summary(day);
      assert.deepEqual(
        [gone.data?.here, gone.data?.leftEarly, gone.data?.away],
        [0, 1, 0],
      );
      for (const search of ['ada', '  learner,   ADA ', 'Ada Learner'])
        assert.equal((await students({ search })).data?.items.length, 1);
      assert.deepEqual((await students({ search: 'zz' })).data?.items, []);

      // Mistakes are taken back newest first, and the day reads as it did.
      const arrivalId = arrived.data?.entryId ?? '';
      const departureId = left.data?.entryId ?? '';
      assert.equal((await remove(arrivalId)).response.status, 422);
      const removed = await remove(departureId);
      assert.equal(removed.response.status, 200, JSON.stringify(removed.error));
      assert.equal(removed.data?.attendanceState, 'late');
      assert.deepEqual((await remove(departureId)).data, removed.data);
      assert.equal((await remove(departureId, 'Other')).response.status, 422);
      assert.equal((await summary(day)).data?.here, 1);

      // Nine school days say too little; on the tenth, three missed is
      // severe, excused or not. Six more late days come from the desk.
      for (let ago = 2; ago <= 7; ago += 1) {
        const late = await enter({
          kind: 'arrival',
          occurredAt: `${schoolDay(ago)}T18:00:00.000Z`,
        });
        assert.equal(late.response.status, 200, JSON.stringify(late.error));
      }
      assert.ok((await mark(schoolDay(8), 'absent')).response.ok);
      assert.ok((await mark(schoolDay(9), 'excused')).response.ok);
      const early = await concerns();
      assert.equal(early.response.status, 200, JSON.stringify(early.error));
      assert.deepEqual(early.data?.items, []);
      assert.ok((await mark(schoolDay(10), 'absent')).response.ok);
      const listed = await concerns();
      assert.equal(listed.data?.total, 1);
      assert.deepEqual(
        listed.data?.items.map((row) => [
          row.givenName,
          row.enrolledDays - row.unmarkedDays,
          row.missedDays,
          row.excusedDays,
          row.lateDays,
          row.unexcusedLateDays,
          row.level,
        ]),
        [['Ada', 10, 3, 1, 7, 7, 'severe']],
      );

      // The school's own codes. One is added once, stands for one state, and
      // cannot share its letters with another in use.
      const codeKey = randomUUID();
      const tardy = await addCode('te', 'late', true, codeKey);
      assert.equal(tardy.response.status, 200, JSON.stringify(tardy.error));
      const tardyId = tardy.data?.codeId ?? '';
      assert.deepEqual(
        (await addCode('te', 'late', true, codeKey)).data,
        tardy.data,
      );
      assert.equal(
        (await addCode('te', 'late', false, codeKey)).response.status,
        409,
      );
      const taken = await addCode('TE', 'absent', false);
      assert.equal(taken.response.status, 422);
      assert.match(taken.error?.message ?? '', /already in use/);
      assert.equal((await addCode('AX', 'absent', true)).response.status, 422);
      const skip = await addCode('SK', 'absent', false);
      const skipId = skip.data?.codeId ?? '';
      assert.deepEqual(
        (await codes()).data?.items.map((row) => [
          row.code,
          row.state,
          row.excused,
        ]),
        [
          ['SK', 'absent', false],
          ['TE', 'late', true],
        ],
      );

      // A marked day carries its code; a code for another state is refused and
      // the day is not marked at all.
      const coded = schoolDay(11);
      const codedKey = randomUUID();
      assert.equal(
        (await mark(coded, 'excused', undefined, { codeId: skipId })).response
          .status,
        422,
      );
      assert.deepEqual(await official(coded), [
        undefined,
        undefined,
        undefined,
      ]);
      const skipped = { codeId: skipId, idempotencyKey: codedKey };
      const first = await mark(coded, 'absent', undefined, skipped);
      assert.ok(first.response.ok, JSON.stringify(first.error));
      const again = await mark(coded, 'absent', undefined, skipped);
      assert.deepEqual(again.data, first.data);
      assert.equal(
        (
          await mark(coded, 'absent', undefined, {
            ...skipped,
            codeId: tardyId,
          })
        ).response.status,
        409,
      );
      assert.deepEqual(await official(coded), ['absent', null, 'SK']);
      const batch = await client.POST('/api/v1/daily-attendance/batches', {
        headers,
        body: {
          operationId,
          date: schoolDay(12),
          idempotencyKey: randomUUID(),
          entries: [
            { enrollmentId, state: 'absent', codeId: skipId, presenceIds: [] },
          ],
        },
      });
      assert.equal(batch.response.status, 200, JSON.stringify(batch.error));
      assert.deepEqual(await official(schoolDay(12)), ['absent', null, 'SK']);

      // At the desk the code decides the excuse, and taking the entry back
      // returns the code the day had.
      const today0 = schoolDay(0);
      const now = new Date(Date.now() - 60_000).toISOString();
      const before = await mark(today0, 'absent', undefined, {
        codeId: skipId,
      });
      assert.ok(before.response.ok, JSON.stringify(before.error));
      await refused(
        { kind: 'arrival', occurredAt: now, codeId: tardyId, excused: false },
        422,
        /attendance code/,
      );
      const late = await enter({
        kind: 'arrival',
        occurredAt: now,
        codeId: tardyId,
        excused: true,
      });
      assert.equal(late.response.status, 200, JSON.stringify(late.error));
      assert.deepEqual(await official(today0), ['late', true, 'TE']);
      const undone = await remove(late.data?.entryId ?? '');
      assert.equal(undone.response.status, 200, JSON.stringify(undone.error));
      assert.deepEqual(await official(today0), ['absent', null, 'SK']);

      // A link opens one student, whatever page they are on.
      const one = async (id: string) => {
        const found = await client.GET('/api/v1/school-office/students', {
          headers,
          params: { query: { operationId, enrollmentId: id } },
        });
        return found.data?.items.map((row) => row.enrollmentId);
      };
      assert.deepEqual(await one(enrollmentId), [enrollmentId]);
      assert.deepEqual(await one(randomUUID()), []);

      // The family sees the same excusal and code; a stranger sees nothing.
      await signIn('guardian-a');
      const family = await client.GET('/api/v1/me/daily-attendance', {
        params: { query: { learnerId, limit: 50 } },
      });
      assert.equal(family.response.status, 200, JSON.stringify(family.error));
      const seen = (date: string) =>
        family.data?.items
          .filter((row) => row.attendanceDate === date && row.isCurrent)
          .map((row) => [row.state, row.excused, row.code, row.codeName]);
      assert.deepEqual(seen(coded), [['absent', null, 'SK', 'Code SK']]);
      assert.deepEqual(seen(schoolDay(3)), [['late', false, null, null]]);
      await signIn('outsider');
      const stranger = await client.GET('/api/v1/me/daily-attendance', {
        params: { query: { learnerId, limit: 50 } },
      });
      assert.deepEqual(stranger.data?.items ?? [], []);
      await signInDesk();

      // A retired code stays on its days and is no longer offered.
      assert.equal((await retireCode(skipId)).response.status, 200);
      assert.equal((await retireCode(skipId)).response.status, 200);
      assert.deepEqual(await official(coded), ['absent', null, 'SK']);
      assert.deepEqual(
        (await codes()).data?.items.map((row) => row.code),
        ['TE'],
      );
      assert.equal(
        (await mark(schoolDay(13), 'absent', undefined, { codeId: skipId }))
          .response.status,
        422,
      );
    } finally {
      await api?.close();
    }
  },
);
