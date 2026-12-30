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
const otherSchoolEnrollmentId = 'f1000000-0000-4000-8000-000000000034';
const learnerId = 'f1000000-0000-4000-8000-000000000020';
const teacherId = 'f1000000-0000-4000-8000-000000000021';
const guardianId = 'f1000000-0000-4000-8000-000000000022';

// Siblings, households with several students, ordering across families and the
// note on a later class need students no caller can stage: they are proven in
// scenarios/school_office_records.sql.
void test(
  'Families and the school keep emergency contacts and households for the front desk',
  disposableRun,
  async () => {
    let api: DisposableApi | undefined;
    try {
      api = await startDisposableApi({
        database: 'becomuna_test_school_office_records',
      });
      const { client, signIn, selectOrganization } = api;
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

      const person = {
        operationId,
        learnerId,
        givenName: 'Nia',
        familyName: 'Lopez',
        relationship: 'Aunt',
        phone: '555 010 0001',
      };
      const mine = () =>
        client.GET('/api/v1/me/emergency-contacts', {
          params: { query: { learnerId } },
        });
      const addMine = (
        body: Partial<typeof person> & {
          mayCollect?: boolean;
          idempotencyKey?: string;
        } = {},
      ) =>
        client.POST('/api/v1/me/emergency-contacts', {
          body: { ...person, idempotencyKey: randomUUID(), ...body },
        });
      const endMine = (contactId: string) =>
        client.POST('/api/v1/me/emergency-contacts/{contactId}/end', {
          params: { path: { contactId } },
        });
      const orderMine = (contactIds: string[]) =>
        client.POST('/api/v1/me/emergency-contacts/order', {
          body: { operationId, learnerId, contactIds },
        });
      const addAtSchool = (body: Partial<typeof person> = {}) =>
        client.POST('/api/v1/school-office/emergency-contacts', {
          headers,
          body: { ...person, idempotencyKey: randomUUID(), ...body },
        });
      const endAtSchool = (contactId: string) =>
        client.POST(
          '/api/v1/school-office/emergency-contacts/{contactId}/end',
          { headers, params: { path: { contactId } } },
        );
      const orderAtSchool = (contactIds: string[]) =>
        client.POST('/api/v1/school-office/emergency-contacts/order', {
          headers,
          body: { operationId, learnerId, contactIds },
        });
      const candidates = () =>
        client.GET('/api/v1/school-office/household-candidates', {
          headers,
          params: { query: { operationId, learnerId } },
        });
      const household = (
        householdId: string,
        memberIds: string[],
        address = '1 Main St',
      ) =>
        client.PUT('/api/v1/school-office/households/{householdId}', {
          headers,
          params: { path: { householdId } },
          body: { operationId, name: 'Learner home', address, memberIds },
        });
      const student = () =>
        client.GET('/api/v1/school-office/students/{enrollmentId}', {
          headers,
          params: { path: { enrollmentId }, query: { operationId } },
        });
      const now = new Date(Date.now() - 60_000).toISOString();
      const group = (
        students: { enrollmentId: string; authorizationId?: string }[],
        idempotencyKey: string = randomUUID(),
        kind: 'arrival' | 'departure' = 'arrival',
      ) =>
        client.POST('/api/v1/school-office/entries/group', {
          headers,
          body: {
            students,
            kind,
            occurredAt: now,
            reason: 'family',
            excused: true,
            idempotencyKey,
          },
        });

      // Strangers and finance staff reach none of it, from either side.
      for (const subject of ['finance-a', 'outsider']) {
        await signIn(subject);
        assert.deepEqual((await mine()).data?.items ?? [], []);
        for (const answer of [
          await addMine(),
          await endMine(randomUUID()),
          await orderMine([randomUUID()]),
          await addAtSchool(),
          await endAtSchool(randomUUID()),
          await orderAtSchool([randomUUID()]),
          await candidates(),
          await household(randomUUID(), [learnerId]),
          await group([{ enrollmentId }]),
        ])
          assert.ok(
            [403, 404].includes(answer.response.status),
            `${subject} ${answer.response.url} ${answer.response.status}`,
          );
      }

      // Nobody reads contacts without signing in.
      const signedOut = await fetch(
        `${api.baseUrl}/api/v1/me/emergency-contacts?learnerId=${learnerId}`,
      );
      assert.equal(signedOut.status, 401);

      // A guardian names someone once, and that they may collect.
      await signIn('guardian-a');
      const key = randomUUID();
      const added = await addMine({ mayCollect: true, idempotencyKey: key });
      assert.equal(added.response.status, 200, JSON.stringify(added.error));
      const auntId = added.data?.contactId ?? '';
      assert.deepEqual(
        (await addMine({ mayCollect: true, idempotencyKey: key })).data,
        added.data,
      );
      assert.equal(
        (await addMine({ mayCollect: false, idempotencyKey: key })).response
          .status,
        409,
      );
      const wrongPhone = await addMine({ phone: 'ask for Nia' });
      assert.equal(wrongPhone.response.status, 422);
      assert.match(wrongPhone.error?.message ?? '', /phone number/);
      const view = await mine();
      assert.equal(view.response.status, 200, JSON.stringify(view.error));
      assert.match(
        view.response.headers.get('cache-control') ?? '',
        /no-store/,
      );
      assert.deepEqual(
        view.data?.items.map((row) => [
          row.operationId,
          row.mayName,
          row.others,
          row.items.map((item) => [item.givenName, item.mayCollect]),
        ]),
        [[operationId, true, 0, [['Nia', true]]]],
      );
      // A guardian has no way in through the school's side.
      assert.ok([403, 404].includes((await addAtSchool()).response.status));
      assert.ok(
        [403, 404].includes((await endAtSchool(auntId)).response.status),
      );

      // The school adds one, calls them first, and cannot end it as a family.
      await signInDesk();
      const coach = await addAtSchool({
        givenName: 'Sam',
        familyName: 'Coach',
        relationship: 'Coach',
      });
      assert.equal(coach.response.status, 200, JSON.stringify(coach.error));
      const coachId = coach.data?.contactId ?? '';
      assert.equal(
        (await orderAtSchool([coachId, auntId])).response.status,
        200,
      );
      assert.equal((await orderAtSchool([auntId])).response.status, 422);
      assert.ok([403, 404].includes((await endMine(coachId)).response.status));
      const card = await student();
      assert.equal(card.response.status, 200, JSON.stringify(card.error));
      assert.deepEqual(
        card.data?.emergencyContacts.map((row) => [
          row.givenName,
          row.addedByFamily,
          row.mayCollect,
        ]),
        [
          ['Sam', false, false],
          ['Nia', true, true],
        ],
      );
      assert.deepEqual(card.data?.siblings, []);
      const authorizationId = card.data?.collectors[0]?.authorizationId ?? '';

      const summary = await client.GET('/api/v1/school-office/summary', {
        headers,
        params: { query: { operationId } },
      });
      const call = await client.POST('/api/v1/school-office/absence-contacts', {
        headers,
        body: {
          enrollmentId,
          date: summary.data?.date ?? '',
          emergencyContactId: auntId,
          method: 'phone',
          outcome: 'reached',
          idempotencyKey: randomUUID(),
        },
      });
      assert.equal(call.response.status, 200, JSON.stringify(call.error));
      assert.equal(
        (await student()).data?.contacts[0]?.emergencyContactName,
        'Nia Lopez',
      );

      // A household keeps one address; an unrelated adult cannot join it.
      const people = await candidates();
      assert.equal(people.response.status, 200, JSON.stringify(people.error));
      assert.deepEqual(
        people.data?.items
          .map((row) => [row.personId, row.isStudent, row.isMember])
          .sort(),
        [
          [learnerId, true, false],
          [guardianId, false, false],
        ].sort(),
      );
      const homeId = randomUUID();
      assert.equal(
        (await household(homeId, [learnerId, teacherId])).response.status,
        422,
      );
      for (const address of ['1 Main St', '2 Main St'])
        assert.equal(
          (await household(homeId, [learnerId, guardianId], address)).response
            .status,
          200,
        );
      const homes = (await student()).data?.households;
      assert.deepEqual(
        homes?.map((row) => [row.address, row.members.length]),
        [['2 Main St', 2]],
      );

      // A group is all or nothing, and repeats as one.
      const mixed = await group([
        { enrollmentId },
        { enrollmentId: otherSchoolEnrollmentId },
      ]);
      assert.ok([403, 404].includes(mixed.response.status));
      assert.deepEqual((await student()).data?.entries, []);
      const groupKey = randomUUID();
      const together = await group([{ enrollmentId }], groupKey);
      assert.equal(
        together.response.status,
        200,
        JSON.stringify(together.error),
      );
      assert.deepEqual(
        (await group([{ enrollmentId }], groupKey)).data,
        together.data,
      );
      assert.equal((await student()).data?.entries.length, 1);
      const alone = await group([{ enrollmentId }], undefined, 'departure');
      assert.equal(alone.response.status, 422);
      assert.ok(authorizationId);

      // The school ends the contact it added.
      assert.equal((await endAtSchool(coachId)).response.status, 200);

      // The guardian says who is called first among the people they added.
      await signIn('guardian-a');
      const second = await addMine({
        givenName: 'Leo',
        relationship: 'Uncle',
        phone: '555 010 0002',
      });
      assert.equal(second.response.status, 200, JSON.stringify(second.error));
      const uncleId = second.data?.contactId ?? '';
      const ordered = await orderMine([uncleId, auntId]);
      assert.equal(ordered.response.status, 200, JSON.stringify(ordered.error));
      assert.deepEqual(
        (await mine()).data?.items[0]?.items.map((item) => item.givenName),
        ['Leo', 'Nia'],
      );
      assert.equal((await orderMine([uncleId])).response.status, 422);
      assert.equal((await endMine(uncleId)).response.status, 200);

      // Taking the contact back ends their pickup too.
      assert.equal((await endMine(auntId)).response.status, 200);
      assert.equal((await endMine(auntId)).response.status, 200);
      const collectors = await client.GET('/api/v1/me/pickup-collectors', {
        params: { query: { learnerId } },
      });
      assert.deepEqual(collectors.data?.items, []);
      assert.deepEqual(
        (await mine()).data?.items.map((row) => [row.others, row.items.length]),
        [[0, 0]],
      );
    } finally {
      await api?.close();
    }
  },
);
