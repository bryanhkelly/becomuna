import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { contextHeaders, grantAndAcceptRoles } from './support/builders.js';
import {
  disposableRun,
  startDisposableApi,
  type DisposableApi,
} from './support/disposable-api.js';

const organizationId = 'f1000000-0000-4000-8000-000000000001';
const operationId = 'f1000000-0000-4000-8000-000000000006';
const enrollmentId = 'f1000000-0000-4000-8000-000000000033';
const learnerId = 'f1000000-0000-4000-8000-000000000020';
const otherLearnerId = 'f1000000-0000-4000-8000-000000000023';
const guardianId = 'f1000000-0000-4000-8000-000000000022';

type Answer = { response: Response; error?: unknown };

// Which level a student is due, unexcused days, and what a code means for a
// transfer are proven in scenarios/attendance_letters_and_exit_codes.sql.
void test(
  'A school sends attendance letters once, and records why a student left',
  disposableRun,
  async () => {
    let api: DisposableApi | undefined;
    try {
      api = await startDisposableApi({
        database: 'becomuna_test_attendance_letters',
      });
      const { client, signIn, selectOrganization } = api;
      const headers = contextHeaders(organizationId, operationId);
      const done = <T extends Answer>(answer: T): T => {
        assert.equal(
          answer.response.status,
          200,
          `${answer.response.url} ${JSON.stringify(answer.error)}`,
        );
        return answer;
      };
      const invalid = (answer: Answer, words: RegExp) => {
        assert.equal(answer.response.status, 422, answer.response.url);
        assert.match(JSON.stringify(answer.error), words);
      };
      const signInStaff = async () => {
        await signIn('staff-a');
        selectOrganization(organizationId);
      };

      await signInStaff();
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
            scope: { attendance: true },
          },
        },
      );
      assert.equal(authority.response.status, 201);

      await grantAndAcceptRoles(api, {
        organizationId,
        operationId,
        grantor: 'staff-a',
        grantee: 'guardian-a',
        personId: guardianId,
        grants: [
          {
            assignmentId: randomUUID(),
            roleCode: 'guardian',
            scopeKind: 'operation',
            scopeId: operationId,
          },
        ],
      });
      await signInStaff();

      const levels = () =>
        client.GET('/api/v1/school-office/attendance-letter-levels', {
          headers,
          params: { query: { operationId } },
        });
      const addLevel = (idempotencyKey: string, days = 1) =>
        client.POST('/api/v1/school-office/attendance-letter-levels', {
          headers,
          body: {
            operationId,
            name: 'First letter',
            counts: 'missed',
            days,
            body: '{student} has missed {days} day.',
            idempotencyKey,
          },
        });
      const retireLevel = (levelId: string) =>
        client.POST(
          '/api/v1/school-office/attendance-letter-levels/{levelId}/retire',
          { headers, params: { path: { levelId } } },
        );
      const due = () =>
        client.GET('/api/v1/school-office/attendance-letters/due', {
          headers,
          params: { query: { operationId } },
        });
      const letters = (view: 'all' | 'not_sent' = 'all', search = 'ada') =>
        client.GET('/api/v1/school-office/attendance-letters', {
          headers,
          params: { query: { operationId, view, search } },
        });
      const send = (levelId: string, idempotencyKey: string = randomUUID()) =>
        client.POST('/api/v1/school-office/attendance-letters', {
          headers,
          body: {
            operationId,
            letters: [{ enrollmentId, levelId }],
            idempotencyKey,
          },
        });
      const today = new Date().toLocaleDateString('en-CA', {
        timeZone: 'America/Los_Angeles',
      });
      const deliver = (
        letterId: string,
        idempotencyKey: string = randomUUID(),
        sentOn = today,
      ) =>
        client.POST(
          '/api/v1/school-office/attendance-letters/{letterId}/deliveries',
          {
            headers,
            params: { path: { letterId } },
            body: {
              method: 'mail',
              recipientName: 'Ada’s father',
              sentOn,
              idempotencyKey,
            },
          },
        );
      const takeBack = (letterId: string) =>
        client.POST(
          '/api/v1/school-office/attendance-letters/{letterId}/remove',
          {
            headers,
            params: { path: { letterId } },
            body: { reason: 'Marked wrongly' },
          },
        );
      const mine = (id = learnerId) =>
        client.GET('/api/v1/me/attendance-letters', {
          headers,
          params: { query: { learnerId: id } },
        });
      const codes = () =>
        client.GET('/api/v1/school-office/exit-codes', {
          headers,
          params: { query: { operationId } },
        });
      const addCode = (
        code: string,
        standardReason: 'transfer_state' | 'home_school',
        idempotencyKey: string = randomUUID(),
      ) =>
        client.POST('/api/v1/school-office/exit-codes', {
          headers,
          body: {
            operationId,
            code,
            name: 'As the state writes it',
            standardReason,
            idempotencyKey,
          },
        });
      const retireCode = (codeId: string) =>
        client.POST('/api/v1/school-office/exit-codes/{codeId}/retire', {
          headers,
          params: { path: { codeId } },
        });
      const exits = (view: 'all' | 'needs_reason' = 'all') =>
        client.GET('/api/v1/school-office/exits', {
          headers,
          params: { query: { operationId, from: today, to: today, view } },
        });
      const leave = (
        why: {
          kind?: 'withdrawn';
          standardReason?: 'illness' | 'transfer_private';
          exitCodeId?: string;
        },
        destination: string | null = null,
        idempotencyKey = 'ada-leaves',
      ) =>
        client.POST('/api/v1/enrollments/{enrollmentId}/exit', {
          headers,
          params: { path: { enrollmentId } },
          body: { ...why, reason: 'Told us', destination, idempotencyKey },
        });
      const setReason = (body: {
        standardReason?: 'illness' | 'transfer_private';
        exitCodeId?: string;
      }) =>
        client.PUT('/api/v1/enrollments/{enrollmentId}/exit/reason', {
          headers,
          params: { path: { enrollmentId } },
          body,
        });

      // Ada misses one day.
      const absent = await client.POST('/api/v1/daily-attendance', {
        headers,
        body: {
          enrollmentId,
          attendanceDate: today,
          state: 'absent',
          presenceIds: [],
          idempotencyKey: randomUUID(),
        },
      });
      assert.ok(absent.response.ok, JSON.stringify(absent.error));
      const levelKey = randomUUID();
      const levelId = done(await addLevel(levelKey)).data!.levelId;
      assert.equal(done(await addLevel(levelKey)).data!.levelId, levelId);
      assert.equal((await addLevel(levelKey, 2)).response.status, 409);
      invalid(await addLevel(randomUUID()), /already in use/);
      assert.deepEqual(
        done(await levels()).data?.items.map((item) => item.levelId),
        [levelId],
      );
      assert.deepEqual(
        done(await due()).data?.items.map((item) => [
          item.enrollmentId,
          item.levelId,
          item.missedDays,
        ]),
        [[enrollmentId, levelId, 1]],
      );
      // Two people press Send at once, and one of them again.
      const sendKey = randomUUID();
      const answers = await Promise.all([
        send(levelId, sendKey),
        send(levelId, sendKey),
        send(levelId),
      ]);
      const sent = answers.flatMap((answer) => done(answer).data!.items);
      const { letterId } = sent[0]!;
      assert.equal(new Set(sent.map((item) => item.letterId)).size, 1);
      assert.equal(sent[0]!.guardiansTold, 1);
      assert.equal(done(await due()).data?.total, 0);
      const copyKey = randomUUID();
      const copy = done(await deliver(letterId, copyKey)).data;
      assert.deepEqual(done(await deliver(letterId, copyKey)).data, copy);
      invalid(
        await deliver(letterId, randomUUID(), '2020-01-01'),
        /date of the letter/,
      );
      const kept = done(await letters()).data?.items[0];
      assert.match(kept?.body ?? '', /^Ada .* has missed 1 day\.$/);
      assert.deepEqual(kept?.deliveries.map((item) => item.method).sort(), [
        'account',
        'mail',
      ]);
      assert.equal(done(await letters('not_sent')).data?.total, 0);
      assert.equal(done(await letters('all', '%')).data?.total, 0);

      const codeKey = randomUUID();
      const moved = done(await addCode('w1', 'transfer_state', codeKey)).data!
        .codeId;
      assert.equal(
        done(await addCode('w1', 'transfer_state', codeKey)).data!.codeId,
        moved,
      );
      assert.equal(
        (await addCode('w1', 'home_school', codeKey)).response.status,
        409,
      );
      invalid(await addCode('W1', 'home_school'), /already in use/);
      const home = done(await addCode('W5', 'home_school')).data!.codeId;
      assert.deepEqual(
        done(await codes()).data?.items.map((item) => item.code),
        ['W1', 'W5'],
      );

      const refused = async (who: string, calls: Promise<Answer>[]) => {
        for (const answer of await Promise.all(calls))
          assert.ok(
            [403, 404].includes(answer.response.status),
            `${who} ${answer.response.url} ${answer.response.status}`,
          );
      };
      const staffOnly = () => [
        levels(),
        addLevel(randomUUID(), 9),
        retireLevel(levelId),
        due(),
        letters(),
        send(levelId),
        deliver(letterId),
        takeBack(letterId),
        codes(),
        addCode('X9', 'home_school'),
        retireCode(moved),
        exits(),
        leave({ standardReason: 'illness' }),
        setReason({ standardReason: 'illness' }),
      ];
      await signIn('guardian-a');
      assert.deepEqual(
        done(await mine()).data?.items.map((item) => [
          item.letterId,
          item.title,
        ]),
        [[letterId, 'First letter']],
      );
      const notice = done(
        await client.GET('/api/v1/me/notifications', {
          headers,
          params: { query: { limit: 50 } },
        }),
      ).data?.items.find(
        (item) => item.payload['event'] === 'attendance.letter.sent',
      );
      assert.equal(notice?.payload['letterId'], letterId);
      assert.ok(notice?.context?.learnerName);
      await refused('guardian', [mine(otherLearnerId), ...staffOnly()]);
      for (const subject of ['finance-a', 'outsider']) {
        await signIn(subject);
        await refused(subject, [mine(), ...staffOnly()]);
      }

      await signInStaff();
      done(await takeBack(letterId));
      done(await takeBack(letterId));
      invalid(await deliver(letterId), /taken back/);
      assert.equal(done(await due()).data?.total, 1);
      done(await retireLevel(levelId));
      assert.equal(done(await due()).data?.total, 0);

      invalid(await leave({}), /reason or code/);
      invalid(
        await leave({ kind: 'withdrawn', standardReason: 'illness' }),
        /without a kind/,
      );
      const left = done(await leave({ standardReason: 'illness' }));
      assert.equal(left.data?.state, 'withdrawn');
      assert.equal(done(await exits('needs_reason')).data?.total, 1);
      invalid(await setReason({ exitCodeId: moved }), /transfer/);
      done(await setReason({ exitCodeId: home }));
      done(await setReason({ exitCodeId: home }));
      // The first request, repeated, does not undo the correction.
      assert.deepEqual(
        done(await leave({ standardReason: 'illness' })).data,
        left.data,
      );
      done(await retireCode(home));
      const exit = done(
        await client.GET('/api/v1/enrollments/{enrollmentId}/exit', {
          headers,
          params: { path: { enrollmentId } },
        }),
      ).data;
      assert.deepEqual(
        [exit?.kind, exit?.standardReason, exit?.code?.code],
        ['withdrawn', 'home_school', 'W5'],
      );
      assert.equal(done(await exits('needs_reason')).data?.total, 0);
      assert.equal(done(await exits()).data?.items[0]?.code, 'W5');
    } finally {
      await api?.close();
    }
  },
);
