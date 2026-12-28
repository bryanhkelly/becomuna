import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { contextHeaders } from './support/builders.js';
import {
  disposableRun,
  startDisposableApi,
  type DisposableApi,
} from './support/disposable-api.js';

const DATABASE = 'becomuna_test_room_supervisors';
const organizationId = 'f1000000-0000-4000-8000-000000000001';
const siteId = 'f1000000-0000-4000-8000-000000000004';
const operationId = 'f1000000-0000-4000-8000-000000000006';
const learnerId = 'f1000000-0000-4000-8000-000000000020';
const graceId = 'f1000000-0000-4000-8000-000000000021';
const samId = 'f1000000-0000-4000-8000-000000000026';
const deploymentId = 'f1000000-0000-4000-8000-000000000010';
const calendarId = 'f1000000-0000-4000-8000-000000000040';

const minutes = (count: number) =>
  new Date(Date.now() + count * 60_000).toISOString();

void test(
  'A manager approves a room supervisor, who receives learners until the approval ends',
  disposableRun,
  async () => {
    let api: DisposableApi | undefined;
    let classId = '';
    try {
      api = await startDisposableApi({ database: DATABASE });
      const { client, signIn, selectOrganization } = api;
      const headers = contextHeaders(organizationId, operationId);
      const ok = <T>(
        step: string,
        answer: { response: Response; data?: T; error?: unknown },
      ): T => {
        assert.ok(
          answer.response.ok,
          `${step}: ${answer.response.status} ${JSON.stringify(answer.error)}`,
        );
        return answer.data as T;
      };
      const status = async (answer: Promise<{ response: Response }>) =>
        (await answer).response.status;
      /** Grace also works at another organization, so chooses this one. */
      const asGrace = async () => {
        await signIn('teacher-a');
        selectOrganization(organizationId);
      };
      const asSam = async () => {
        await signIn('staff-a');
        selectOrganization(undefined);
      };
      const supervision = async (personId: string) =>
        ok(
          'read room supervision',
          await client.GET(
            '/api/v1/organizations/{organizationId}/people/{personId}/room-supervision',
            { headers, params: { path: { organizationId, personId } } },
          ),
        ).items;
      const place = async (personId: string) => {
        const assignmentId = randomUUID();
        ok(
          'place staff',
          await client.POST(
            '/api/v1/organizations/{organizationId}/operations/{operationId}/staff-assignments',
            {
              headers,
              params: { path: { organizationId, operationId } },
              body: {
                assignmentId,
                personId,
                role: 'facilitator',
                validFrom: minutes(-60),
              },
            },
          ),
        );
        return assignmentId;
      };
      const giveRoomRole = async (personId: string) =>
        ok(
          'give the room role',
          await client.POST(
            '/api/v1/organizations/{organizationId}/role-assignments',
            {
              headers,
              params: { path: { organizationId } },
              body: {
                assignmentId: randomUUID(),
                personId,
                roleCode: 'room_facilitator',
                scopeKind: 'operation',
                scopeId: operationId,
              },
            },
          ),
        );
      const recordClearance = async (personId: string, validTo: string) => {
        const qualificationId = randomUUID();
        ok(
          'record a clearance',
          await client.PUT(
            '/api/v1/organizations/{organizationId}/people/{personId}/qualifications/{qualificationId}',
            {
              headers: { ...headers, 'Idempotency-Key': qualificationId },
              params: { path: { organizationId, personId, qualificationId } },
              body: {
                kind: 'clearance',
                title: 'Background check',
                issuer: 'State registry',
                validFrom: minutes(-60),
                validTo,
                verified: true,
              },
            },
          ),
        );
        return qualificationId;
      };
      const approve = (
        assignmentId: string,
        qualificationId: string,
        idempotencyKey: string = randomUUID(),
      ) =>
        client.PUT(
          '/api/v1/organizations/{organizationId}/operations/{operationId}/staff-assignments/{assignmentId}/room-supervision',
          {
            headers,
            params: { path: { organizationId, operationId, assignmentId } },
            body: {
              qualificationId,
              validTo: minutes(60 * 24 * 300),
              idempotencyKey,
            },
          },
        );
      const withdraw = (assignmentId: string) =>
        client.POST(
          '/api/v1/organizations/{organizationId}/operations/{operationId}/staff-assignments/{assignmentId}/room-supervision/withdrawal',
          {
            headers,
            params: { path: { organizationId, operationId, assignmentId } },
            body: { reason: 'Left the program' },
          },
        );
      /** A class session in its own room, and that room's supervision. */
      const openRoom = async (name: string, from: number) => {
        const spaceId = randomUUID();
        const occurrenceId = randomUUID();
        const eventId = randomUUID();
        const blockId = randomUUID();
        ok(
          'add a room',
          await client.POST('/api/v1/organizations/{organizationId}/spaces', {
            headers,
            params: { path: { organizationId } },
            body: {
              id: spaceId,
              siteId,
              name,
              kind: 'classroom',
              capacity: 10,
            },
          }),
        );
        ok(
          'schedule a session',
          await client.POST('/api/v1/classes/{classId}/sessions', {
            headers,
            params: { path: { classId } },
            body: {
              occurrenceId,
              eventId,
              calendarId,
              title: name,
              startsAt: minutes(from),
              endsAt: minutes(from + 50),
            },
          }),
        );
        ok(
          'reserve the room',
          await client.POST(
            '/api/v1/class-sessions/{occurrenceId}/room-reservations',
            {
              headers,
              params: { path: { occurrenceId } },
              body: { spaceId, reservationId: randomUUID() },
            },
          ),
        );
        ok(
          'establish supervision',
          await client.POST('/api/v1/supervision-blocks', {
            headers,
            body: { blockId, eventId, spaceId },
          }),
        );
        return blockId;
      };
      const candidates = async (blockId: string) =>
        ok(
          'read who can be assigned',
          await client.GET(
            '/api/v1/supervision-blocks/{blockId}/staff-candidates',
            { headers, params: { path: { blockId } } },
          ),
        ).items.map((item) => item.staffAssignmentId);
      const assign = (
        blockId: string,
        assignmentId: string,
        personId: string,
        role: 'primary' | 'backup',
        supervisionStaffId: string,
      ) =>
        client.POST('/api/v1/supervision-blocks/{blockId}/staff-assignments', {
          headers,
          params: { path: { blockId } },
          body: { assignmentId, personId, supervisionStaffId, role },
        });
      const checkIn = (supervisionStaffId: string) =>
        client.POST(
          '/api/v1/supervision-assignments/{supervisionStaffId}/duty',
          {
            headers,
            params: { path: { supervisionStaffId } },
            body: {
              eventId: randomUUID(),
              requestId: randomUUID(),
              action: 'check_in',
            },
          },
        );
      const roster = async (blockId: string) =>
        ok(
          'read the room roster',
          await client.GET(
            '/api/v1/supervision-blocks/{blockId}/presence/roster',
            { headers, params: { path: { blockId } } },
          ),
        ).items;
      const receive = (blockId: string, enrollmentId: string) =>
        client.POST('/api/v1/supervision-blocks/{blockId}/presence/check-in', {
          headers,
          params: { path: { blockId } },
          body: { enrollmentId, presenceId: randomUUID() },
        });

      // Placed, but each thing still missing is named in turn.
      await asSam();
      await giveRoomRole(samId);
      const sam = await place(samId);
      assert.equal((await supervision(samId))[0]?.blocker, 'self');
      await giveRoomRole(graceId);
      const grace = await place(graceId);
      const before = (await supervision(graceId))[0];
      assert.deepEqual(
        [before?.assignmentId, before?.approved, before?.blocker],
        [grace, false, 'clearance'],
      );
      const clearanceEnds = minutes(60 * 24 * 90);
      const clearance = await recordClearance(graceId, clearanceEnds);
      const ready = (await supervision(graceId))[0];
      assert.equal(ready?.blocker, null);
      assert.deepEqual(ready?.clearances, [
        {
          qualificationId: clearance,
          title: 'Background check',
          validTo: clearanceEnds,
        },
      ]);

      // Nobody approves themself, and only a manager approves anyone.
      const samClearance = await recordClearance(samId, clearanceEnds);
      assert.equal(await status(approve(sam, samClearance)), 422);
      await asGrace();
      assert.ok([403, 404].includes(await status(approve(grace, clearance))));

      // Not approved: not offered for a room, and refused.
      await asSam();
      // A site takes rooms once it has an address.
      const sitePath = { path: { organizationId, siteId } };
      const site = ok(
        'read the site',
        await client.GET(
          '/api/v1/organizations/{organizationId}/sites/{siteId}/profile',
          { headers, params: sitePath },
        ),
      );
      ok(
        'give the site an address',
        await client.POST(
          '/api/v1/organizations/{organizationId}/sites/{siteId}/setup-details',
          {
            headers,
            params: sitePath,
            body: {
              id: randomUUID(),
              expected: {
                siteId: site.siteId,
                organizationId: site.organizationId,
                profileRevision: site.profileRevision,
                status: site.status,
              },
              delivery: 'in_person',
              address: {
                line1: '1 North Street',
                city: 'Oakland',
                country: 'US',
              },
              mailingAddress: null,
              description: null,
              communityServed: null,
              contactEmail: null,
              contactPhone: null,
              websiteUrl: null,
            },
          },
        ),
      );
      // Ada, who is under 18, joins a class that meets in person.
      classId = ok(
        'place the class',
        await client.POST('/api/v1/classes', {
          headers,
          body: {
            deploymentId,
            title: 'Pottery',
            deliveryMode: 'onsite',
            sessionCount: 1,
            startsAt: minutes(-180),
            endsAt: minutes(60 * 24 * 7),
            idempotencyKey: randomUUID(),
          },
        }),
      ).classId;
      ok(
        'open the class',
        await client.POST('/api/v1/classes/{classId}/registration', {
          headers,
          params: { path: { classId } },
          body: { open: true, audience: 'open', idempotencyKey: randomUUID() },
        }),
      );
      ok(
        'enroll the learner',
        await client.POST('/api/v1/class-enrollments', {
          headers,
          body: {
            personId: learnerId,
            classId,
            creditMode: 'noncredit',
            idempotencyKey: randomUUID(),
          },
        }),
      );
      ok(
        'staff the class',
        await client.POST('/api/v1/classes/{classId}/staff-assignments', {
          headers,
          params: { path: { classId } },
          body: {
            assignmentId: randomUUID(),
            personId: graceId,
            role: 'facilitator',
            validFrom: minutes(-30),
          },
        }),
      );
      const later = await openRoom('Elm room', 90);
      assert.deepEqual(await candidates(later), []);
      const early = randomUUID();
      assert.ok(
        [403, 404].includes(
          await status(assign(later, grace, graceId, 'primary', early)),
        ),
      );

      // Approved until the clearance ends, once however often it is sent.
      const key = randomUUID();
      const approved = ok(
        'approve',
        await approve(grace, clearance, key),
      ).decisionId;
      assert.equal(
        ok('repeat', await approve(grace, clearance, key)).decisionId,
        approved,
      );
      const after = (await supervision(graceId))[0];
      assert.deepEqual(
        [after?.approved, after?.approvedUntil, after?.clearance],
        [true, clearanceEnds, 'Background check'],
      );
      assert.deepEqual(await candidates(later), [grace]);
      // This one starts in moments: only people approved by then can take it.
      const opensAt = Date.now() + 5_000;
      const now = await openRoom('Oak room', 5 / 60);
      const onDuty = randomUUID();
      const planned = randomUUID();
      ok('assign now', await assign(now, grace, graceId, 'primary', onDuty));
      ok(
        'assign later',
        await assign(later, grace, graceId, 'primary', planned),
      );

      // She receives the class's learners, with no grant for each of them.
      await asGrace();
      await delay(Math.max(0, opensAt + 500 - Date.now()));
      ok('go on duty', await checkIn(onDuty));
      const [ada, ...others] = await roster(now);
      assert.ok(ada);
      assert.equal(others.length, 0);
      assert.deepEqual([ada.personId, ada.onSite], [learnerId, false]);
      ok('receive the learner', await receive(now, ada.enrollmentId));
      assert.equal((await roster(now))[0]?.onSite, true);

      // Someone who does not supervise the room sees and receives nobody.
      await asSam();
      assert.deepEqual(await roster(now), []);
      assert.ok(
        [403, 404].includes(await status(receive(now, ada.enrollmentId))),
      );

      // Withdrawn: she keeps the room she is in and loses the later one.
      assert.equal(ok('withdraw', await withdraw(grace)).onDuty, true);
      assert.equal(ok('again', await withdraw(grace)).onDuty, true);
      assert.equal((await supervision(graceId))[0]?.approved, false);
      const elm = ok(
        'read the later room',
        await client.GET('/api/v1/supervision-blocks/{blockId}/staff', {
          headers,
          params: { path: { blockId: later } },
        }),
      ).items;
      assert.ok(elm[0]?.releasedAt);
      assert.deepEqual(await candidates(later), []);
      await asGrace();
      assert.equal((await roster(now))[0]?.onSite, true);

      // Revoking the clearance ends an approval that rests on it.
      await asSam();
      ok('approve again', await approve(grace, clearance));
      ok(
        'revoke the clearance',
        await client.POST(
          '/api/v1/organizations/{organizationId}/qualifications/{qualificationId}/decision',
          {
            headers,
            params: { path: { organizationId, qualificationId: clearance } },
            body: { decision: 'revoke', reason: 'Expired early' },
          },
        ),
      );
      const revoked = (await supervision(graceId))[0];
      assert.deepEqual(
        [revoked?.approved, revoked?.blocker],
        [false, 'clearance'],
      );
      assert.equal(await status(approve(grace, clearance)), 422);
    } finally {
      await api?.close();
    }
  },
);
