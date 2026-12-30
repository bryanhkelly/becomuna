import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { contextHeaders, grantAndAcceptRoles } from './support/builders.js';
import {
  disposableRun,
  startDisposableApi,
  type DisposableApi,
} from './support/disposable-api.js';

const DATABASE = 'becomuna_test_child_safety';
const organizationId = 'f1000000-0000-4000-8000-000000000001';
const operationId = 'f1000000-0000-4000-8000-000000000006';
const enrollmentId = 'f1000000-0000-4000-8000-000000000033';
const learnerId = 'f1000000-0000-4000-8000-000000000020';
const teacherId = 'f1000000-0000-4000-8000-000000000021';
const guardianId = 'f1000000-0000-4000-8000-000000000022';

// The stages of an overdue report need a report hours old, which no caller can
// make. scenarios/child_safety_workflows.sql proves them.
void test(
  'A guardian names who may collect a child, and lifting a custody hold takes two people',
  disposableRun,
  async () => {
    let api: DisposableApi | undefined;
    try {
      api = await startDisposableApi({ database: DATABASE });
      const { client, signIn, selectOrganization } = api;
      /** Grace also works at another organization, so chooses this one. */
      const signInGrace = async () => {
        await signIn('teacher-a');
        selectOrganization(organizationId);
      };
      const headers = contextHeaders(organizationId, operationId);

      // Sam runs the center and is on its safeguarding team; Grace joins it.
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
            scope: {
              attendance: true,
              custody: true,
              enrollment: true,
              health: true,
            },
          },
        },
      );
      assert.equal(
        authority.response.status,
        201,
        JSON.stringify(authority.error),
      );

      const collectors = () =>
        client.GET('/api/v1/me/pickup-collectors', {
          params: { query: { learnerId } },
        });
      const add = (body: {
        self: boolean;
        givenName?: string;
        familyName?: string;
        relationship?: string;
        validTo?: string;
        idempotencyKey: string;
      }) =>
        client.POST('/api/v1/me/pickup-collectors', {
          body: { learnerId, ...body },
        });
      const grandmother = {
        self: false,
        givenName: 'Rosa',
        familyName: 'Lopez',
        relationship: 'Grandmother',
      };
      const stop = (authorizationId: string) =>
        client.POST(
          '/api/v1/me/pickup-collectors/{authorizationId}/revocation',
          { params: { path: { authorizationId } } },
        );

      // Neither staff nor the child can say who collects the child.
      for (const subject of ['staff-a', 'teacher-a', 'learner-a']) {
        await (subject === 'teacher-a' ? signInGrace() : signIn(subject));
        assert.equal((await collectors()).response.status, 404);
        assert.equal(
          (await add({ ...grandmother, idempotencyKey: randomUUID() })).response
            .status,
          404,
        );
      }

      await signIn('guardian-a');
      const none = await collectors();
      assert.equal(none.response.status, 200, JSON.stringify(none.error));
      assert.match(
        none.response.headers.get('cache-control') ?? '',
        /no-store/,
      );
      assert.deepEqual(none.data, {
        mayAuthorize: true,
        onHold: false,
        items: [],
      });
      const key = randomUUID();
      const added = await add({ ...grandmother, idempotencyKey: key });
      assert.equal(added.response.status, 200, JSON.stringify(added.error));
      assert.deepEqual(
        (await add({ ...grandmother, idempotencyKey: key })).data,
        added.data,
      );
      const again = await add({ ...grandmother, idempotencyKey: randomUUID() });
      assert.equal(again.response.status, 409);
      const ended = await add({
        ...grandmother,
        givenName: 'Ana',
        validTo: '2020-01-01T00:00:00Z',
        idempotencyKey: randomUUID(),
      });
      assert.equal(ended.response.status, 422);
      const own = await add({ self: true, idempotencyKey: randomUUID() });
      assert.equal(own.response.status, 200, JSON.stringify(own.error));
      const listed = async () =>
        (await collectors()).data?.items.map((item) => [
          item.givenName,
          item.relationship,
          item.isSelf,
        ]);
      assert.deepEqual(await listed(), [
        ['Ruth', 'Guardian', true],
        ['Rosa', 'Grandmother', false],
      ]);
      const authorizationId = added.data?.authorizationId ?? '';
      await signInGrace();
      assert.equal((await stop(authorizationId)).response.status, 404);

      // Without the safeguarding permission nobody reads or lifts a hold.
      const holds = () =>
        client.GET('/api/v1/student-custody-holds', {
          headers,
          params: { query: { operationId } },
        });
      for (const subject of ['finance-a', 'outsider']) {
        await signIn(subject);
        assert.notEqual((await holds()).response.status, 200);
      }
      await signInGrace();
      const recordHold = {
        operationId,
        personId: learnerId,
        reason: 'Court order pending',
        validFrom: '2026-01-01T00:00:00.000Z',
        idempotencyKey: randomUUID(),
      };
      const record = () =>
        client.POST('/api/v1/student-custody-holds', {
          headers,
          body: recordHold,
        });
      const recorded = await record();
      assert.equal(
        recorded.response.status,
        200,
        JSON.stringify(recorded.error),
      );
      const custodyHoldId = recorded.data?.custodyHoldId ?? '';
      const ask = (evidence: string, idempotencyKey: string) =>
        client.POST('/api/v1/student-custody-holds/{custodyHoldId}/releases', {
          headers,
          params: { path: { custodyHoldId } },
          body: { operationId, basis: 'court_order', evidence, idempotencyKey },
        });
      const decide = (releaseId: string, decision: 'approved' | 'declined') =>
        client.POST(
          '/api/v1/student-custody-holds/{custodyHoldId}/releases/{releaseId}/decision',
          {
            headers,
            params: { path: { custodyHoldId, releaseId } },
            body: { operationId, decision, note: 'I read the court order' },
          },
        );
      assert.equal((await ask('Too short', randomUUID())).response.status, 400);
      const askKey = randomUUID();
      const evidence = 'Order 12 seen on Monday';
      const asked = await ask(evidence, askKey);
      assert.equal(asked.response.status, 200, JSON.stringify(asked.error));
      assert.deepEqual((await ask(evidence, askKey)).data, asked.data);
      const releaseId = asked.data?.releaseId ?? '';
      assert.notEqual(
        (await decide(releaseId, 'approved')).response.status,
        200,
        'nobody approves their own request',
      );

      await signIn('guardian-a');
      assert.equal((await collectors()).data?.onHold, true);
      assert.equal(
        (
          await add({
            ...grandmother,
            givenName: 'Ana',
            idempotencyKey: randomUUID(),
          })
        ).response.status,
        422,
      );
      assert.notEqual((await holds()).response.status, 200);
      assert.notEqual(
        (await decide(releaseId, 'approved')).response.status,
        200,
      );

      await signIn('staff-a');
      const open = await holds();
      assert.equal(open.response.status, 200, JSON.stringify(open.error));
      assert.deepEqual(
        open.data?.items.map((item) => [
          item.custodyHoldId,
          item.givenName,
          item.recordedByName,
          item.release?.evidence,
          item.release?.requestedByMe,
        ]),
        [[custodyHoldId, 'Ada', 'Grace Teacher', evidence, false]],
      );
      // The reviewer is told who asked and about which child.
      const asking = (
        await client.GET('/api/v1/me/notifications', {
          headers,
          params: { query: { limit: 50 } },
        })
      ).data?.items.find((item) => item.payload['itemId'] === releaseId);
      assert.equal(asking?.context?.personName, 'Grace Teacher');
      assert.match(asking?.context?.learnerName ?? '', /^Ada /);
      const lifted = await decide(releaseId, 'approved');
      assert.equal(lifted.response.status, 200, JSON.stringify(lifted.error));
      assert.deepEqual(lifted.data, { releaseId, state: 'approved' });
      assert.equal((await decide(releaseId, 'declined')).response.status, 409);
      assert.deepEqual((await holds()).data?.items, []);
      await signInGrace();
      assert.deepEqual((await record()).data, recorded.data);

      await signIn('guardian-a');
      assert.equal((await collectors()).data?.onHold, false);
      const stopped = await stop(authorizationId);
      assert.equal(stopped.response.status, 200, JSON.stringify(stopped.error));
      assert.deepEqual((await stop(authorizationId)).data, stopped.data);
      assert.deepEqual(await listed(), [['Ruth', 'Guardian', true]]);

      // Both people on the team heard their part of the lift request.
      const events = async () =>
        (
          await client.GET('/api/v1/me/notifications', {
            params: { query: { limit: 50 } },
          })
        ).data?.items
          .filter((item) => item.kind === 'workflow')
          .map((item) => [item.payload['event'], item.payload['state']]) ?? [];
      const has = async (event: string, state?: string) =>
        assert.ok(
          (await events()).some(
            (item) => item[0] === event && item[1] === state,
          ),
          `${event} ${state ?? ''}`,
        );
      const contextOf = async (event: string) =>
        (
          await client.GET('/api/v1/me/notifications', {
            headers,
            params: { query: { limit: 50 } },
          })
        ).data?.items.find((item) => item.payload['event'] === event)?.context;
      await signInGrace();
      await has('custody.release.decided', 'approved');

      // A family's health update reaches health staff, and the answer returns.
      await signIn('guardian-a');
      const update = await client.POST('/api/v1/guardian-health-updates', {
        body: {
          operationId,
          learnerId,
          details: { summary: 'Carries an inhaler' },
          idempotencyKey: randomUUID(),
        },
      });
      assert.equal(update.response.status, 200, JSON.stringify(update.error));
      await signIn('staff-a');
      await has('health.update.submitted');
      assert.match(
        (await contextOf('health.update.submitted'))?.learnerName ?? '',
        /^Ada /,
      );
      const decided = await client.POST(
        '/api/v1/guardian-health-updates/{updateId}/decision',
        {
          headers,
          params: { path: { updateId: update.data?.updateId ?? '' } },
          body: { decision: 'returned', note: 'Which inhaler?' },
        },
      );
      assert.equal(decided.response.status, 200, JSON.stringify(decided.error));
      const { data: afterDecision } = await client.GET(
        '/api/v1/me/notifications',
        { params: { query: { limit: 50 } } },
      );
      assert.deepEqual(
        afterDecision?.items
          .filter((item) => item.payload['itemId'] === update.data?.updateId)
          .map((item) => item.state),
        ['archived'],
        'the request is dismissed once it is decided',
      );
      const visit = await client.POST('/api/v1/student-health-visits', {
        headers,
        body: {
          operationId,
          personId: learnerId,
          occurredAt: '2026-03-10T15:00:00.000Z',
          details: { observation: 'Headache' },
          idempotencyKey: randomUUID(),
        },
      });
      assert.equal(visit.response.status, 200, JSON.stringify(visit.error));
      await signIn('guardian-a');
      await has('health.update.reviewed', 'returned');
      await has('health.visit.recorded');
      assert.equal(
        (await contextOf('health.visit.recorded'))?.learnerName,
        'Ada',
      );

      // An absence, and the answer to its excuse, name the child and the day.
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
      const attendanceDate = new Date().toISOString().slice(0, 10);
      await signIn('staff-a');
      const absent = await client.POST('/api/v1/daily-attendance', {
        headers,
        body: {
          enrollmentId,
          attendanceDate,
          state: 'absent',
          presenceIds: [],
          idempotencyKey: randomUUID(),
        },
      });
      assert.equal(absent.response.status, 200, JSON.stringify(absent.error));
      await signIn('guardian-a');
      assert.deepEqual(await contextOf('attendance.absence.recorded'), {
        learnerName: 'Ada',
        learnerId,
      });
      const excuse = await client.POST(
        '/api/v1/daily-attendance/{attendanceId}/excuse-requests',
        {
          params: { path: { attendanceId: absent.data?.attendanceId ?? '' } },
          body: { reason: 'Dentist', idempotencyKey: randomUUID() },
        },
      );
      assert.equal(excuse.response.status, 200, JSON.stringify(excuse.error));
      await signIn('staff-a');
      const excused = await client.POST(
        '/api/v1/attendance-excuses/{requestId}/review',
        {
          headers,
          params: { path: { requestId: excuse.data?.requestId ?? '' } },
          body: {
            operationId,
            decision: 'approved',
            reason: 'Thank you',
            idempotencyKey: randomUUID(),
          },
        },
      );
      assert.equal(excused.response.status, 200, JSON.stringify(excused.error));
      await signIn('guardian-a');
      assert.deepEqual(await contextOf('attendance.excuse.reviewed'), {
        learnerName: 'Ada',
        learnerId,
        day: attendanceDate,
      });
    } finally {
      await api?.close();
    }
  },
);
