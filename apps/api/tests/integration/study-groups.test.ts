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
const learnerId = 'f1000000-0000-4000-8000-000000000020';
const teacherId = 'f1000000-0000-4000-8000-000000000021';
const guardianId = 'f1000000-0000-4000-8000-000000000022';
const classId = 'f1000000-0000-4000-8000-000000000030';
const enrollmentId = 'f1000000-0000-4000-8000-000000000035';

/** Fails with the API's own explanation. */
function is(
  result: { response: Response; error?: unknown },
  status: number,
  step: string,
) {
  assert.equal(
    result.response.status,
    status,
    `${step}: ${JSON.stringify(result.error)}`,
  );
}

void test(
  'A child joins a study group with a guardian’s permission, attends, and leaves when it is withdrawn',
  disposableRun,
  async () => {
    let api: DisposableApi | undefined;
    try {
      api = await startDisposableApi({
        database: 'becomuna_test_study_groups',
      });
      const { client, signIn } = api;
      const headers = contextHeaders(organizationId, operationId);
      const inClass = { headers, params: { path: { classId } } };
      const groups = '/api/v1/classes/{classId}/study-groups' as const;
      const group = `${groups}/{groupId}` as const;
      const key = () => ({ idempotencyKey: randomUUID() });

      // Being given the teacher role is enough to run study groups.
      await grantAndAcceptRoles(api, {
        organizationId,
        operationId,
        grantor: 'staff-a',
        grantee: 'teacher-a',
        personId: teacherId,
        grants: [
          {
            assignmentId: randomUUID(),
            roleCode: 'teacher',
            scopeKind: 'operation',
            scopeId: operationId,
          },
        ],
      });
      const asTeacher = () => signIn('teacher-a', organizationId);
      const create = (title: string, idempotencyKey: string = randomUUID()) =>
        client.POST(groups, { ...inClass, body: { title, idempotencyKey } });
      const createKey = randomUUID();
      const created = await create('Essay circle', createKey);
      is(created, 200, 'teacher creates a group');
      const groupId = created.data?.groupId ?? '';
      assert.deepEqual(
        (await create('Essay circle', createKey)).data,
        created.data,
      );
      const inGroup = { headers, params: { path: { classId, groupId } } };
      const detail = await client.GET(group, inGroup);
      is(detail, 200, 'teacher reads the group');
      const settings = {
        title: 'Essay circle',
        description: 'Drafts and feedback.',
        groupKind: 'study_circle' as const,
        capacity: 5,
      };
      const change = (expectedRevision: number) =>
        client.PUT(`${group}/settings`, {
          ...inGroup,
          body: { ...settings, expectedRevision, ...key() },
        });
      const revision = detail.data?.settingsRevision ?? 0;
      is(await change(revision), 200, 'teacher changes the settings');
      is(await change(revision), 409, 'an old copy cannot overwrite them');
      assert.equal(
        (await client.GET(group, inGroup)).data?.description,
        settings.description,
      );

      const act = (
        action: 'invite' | 'accept' | 'leave',
        memberId?: string,
        target = groupId,
      ) =>
        client.POST(`${group}/membership-actions`, {
          headers,
          params: { path: { classId, groupId: target } },
          body: {
            enrollmentId,
            action,
            ...(memberId ? { memberId } : {}),
            ...key(),
          },
        });
      is(await act('invite'), 200, 'teacher invites a learner');
      const memberships = await client.GET(`${group}/memberships`, inGroup);
      is(memberships, 200, 'teacher lists members');
      assert.deepEqual(
        memberships.data?.items.map((item) => [item.enrollmentId, item.state]),
        [[enrollmentId, 'invited']],
      );
      const memberId = memberships.data?.items[0]?.memberId ?? '';

      // The learner's age is not known to be 18, so a guardian decides.
      await signIn('learner-a');
      is(await act('accept', memberId), 404, 'learner joins unpermitted');

      const policies =
        '/api/v1/classes/{classId}/study-group-participation-policies' as const;
      const publish = (policyVersion: string, idempotencyKey: string) =>
        client.POST(policies, {
          ...inClass,
          body: { policyVersion, idempotencyKey },
        });
      const version = 'Study group rules 2027';
      for (const subject of ['learner-a', 'guardian-a', 'outsider']) {
        await signIn(subject);
        const refused = await publish(version, randomUUID());
        assert.ok(
          [403, 404].includes(refused.response.status),
          `${subject} published a policy`,
        );
      }
      await asTeacher();
      is(await publish(version, randomUUID()), 404, 'teacher publishes');

      // The manager does not teach this class.
      await signIn('staff-a');
      const publishKey = randomUUID();
      const published = await publish(version, publishKey);
      is(published, 200, 'manager publishes');
      assert.deepEqual(
        (await publish(version, publishKey)).data,
        published.data,
      );
      is(await publish('Other rules', publishKey), 409, 'a key is reused');
      is(
        await publish(version.toUpperCase(), randomUUID()),
        409,
        'a name is reused',
      );
      const listed = await client.GET(
        '/api/v1/organizations/{organizationId}/record-choices',
        {
          headers,
          params: {
            path: { organizationId },
            query: { kind: 'participation_policy', relatedId: classId },
          },
        },
      );
      assert.deepEqual(
        listed.data?.items.map((item) => [item.id, item.label]),
        [[published.data?.policyId, version]],
      );
      const authorityId = randomUUID();
      is(
        await client.POST(
          '/api/v1/organizations/{organizationId}/guardian-authorities',
          {
            headers: { ...headers, 'idempotency-key': authorityId },
            params: { path: { organizationId } },
            body: {
              authorityId,
              guardianId,
              dependentId: learnerId,
              scope: { instruction: true },
            },
          },
        ),
        201,
        'manager records the guardian',
      );

      await signIn('guardian-a');
      const requests = async () => {
        const result = await client.GET(
          '/api/v1/classes/{classId}/study-group-guardian-consents',
          inClass,
        );
        is(result, 200, 'guardian lists permissions');
        return result.data?.items ?? [];
      };
      const [asked] = await requests();
      assert.equal(asked?.groupId, groupId);
      assert.equal(asked.policyVersion, version);
      assert.equal(asked.participationAllowed, false);
      const decide = (
        decision: 'granted' | 'revoked',
        expectedHead?: string | null,
        policyVersion = version,
      ) =>
        client.POST(`${group}/guardian-consent`, {
          ...inGroup,
          body: {
            enrollmentId,
            policyVersion,
            decision,
            ...(expectedHead ? { expectedHead } : {}),
            ...key(),
          },
        });
      is(await decide('granted', null, 'Other rules'), 404, 'wrong policy');
      is(await decide('granted'), 200, 'guardian agrees');
      const [agreed] = await requests();
      assert.equal(agreed?.participationAllowed, true);

      await signIn('learner-a');
      is(await decide('granted', agreed.consentId), 404, 'learner decides');
      is(await act('accept', memberId), 200, 'learner joins');

      // A session a moment away, so attendance can be taken once it starts.
      await asTeacher();
      const calendars = await client.GET(
        '/api/v1/classes/{classId}/study-group-calendars',
        inClass,
      );
      is(calendars, 200, 'teacher lists calendars');
      const calendarId = calendars.data?.items[0]?.calendarId ?? '';
      const startsAt = Date.now() + 3000;
      const scheduled = await client.POST(`${group}/sessions`, {
        ...inGroup,
        body: {
          calendarId,
          title: 'First meeting',
          startsAt: new Date(startsAt).toISOString(),
          endsAt: new Date(startsAt + 1000).toISOString(),
          ...key(),
        },
      });
      is(scheduled, 200, 'teacher schedules');
      const occurrence = {
        headers,
        params: {
          path: {
            classId,
            groupId,
            occurrenceId: scheduled.data?.occurrenceId ?? '',
          },
        },
      };
      const attendance = `${group}/sessions/{occurrenceId}/attendance` as const;
      const mark = (
        state: 'present' | 'absent',
        expectedRevision: number,
        correction: { attendanceId?: string; reason?: string } = {},
      ) =>
        client.POST(attendance, {
          ...occurrence,
          body: { memberId, state, expectedRevision, ...correction, ...key() },
        });
      is(await mark('present', 0), 422, 'attendance before the start');
      const close = () =>
        client.POST(`${group}/closure`, {
          ...inGroup,
          body: { reason: 'The term ended.', ...key() },
        });
      is(await close(), 422, 'a group with a session ahead closes');
      const until = (time: number) =>
        new Promise((resolve) =>
          setTimeout(resolve, Math.max(0, time - Date.now()) + 200),
        );
      await until(startsAt);
      const marked = await mark('absent', 0);
      is(marked, 200, 'teacher takes attendance');
      const attendanceId = marked.data?.attendanceId ?? '';
      is(await mark('present', 1, { attendanceId }), 422, 'no reason given');
      is(
        await mark('present', 1, { attendanceId, reason: 'Arrived late.' }),
        200,
        'teacher corrects attendance',
      );
      const records = await client.GET(attendance, occurrence);
      is(records, 200, 'teacher lists attendance');
      assert.deepEqual(
        records.data?.items.map((item) => [item.state, item.revision]),
        [['present', 2]],
      );
      await signIn('learner-a');
      const own = await mark('present', 2, { attendanceId, reason: 'Mine' });
      assert.ok([403, 404].includes(own.response.status));

      // Withdrawing the permission closes the group to the child at once.
      await signIn('guardian-a');
      is(await decide('revoked', agreed.consentId), 200, 'guardian withdraws');
      is(await decide('revoked', agreed.consentId), 409, 'withdrawn twice');
      await signIn('learner-a');
      const visible = await client.GET(groups, inClass);
      assert.deepEqual(visible.data?.items, []);

      // A group started later uses the class's policy without another step.
      await asTeacher();
      const second = await create('Reading circle');
      const later = second.data?.groupId ?? '';
      is(await act('invite', undefined, later), 200, 'second invitation');
      await signIn('guardian-a');
      assert.deepEqual(
        (await requests())
          .filter((item) => item.groupId === later)
          .map((item) => item.policyVersion),
        [version],
      );

      await signIn('staff-a');
      const bind = () =>
        client.POST(`${group}/consent-policy`, {
          ...inGroup,
          body: {
            consentScopeId: published.data?.policyId ?? '',
            ...key(),
          },
        });
      is(await bind(), 404, 'a manager who does not teach picks a policy');
      await grantAndAcceptRoles(api, {
        organizationId,
        operationId,
        grantor: 'staff-a',
        grantee: 'teacher-a',
        personId: teacherId,
        grants: [
          {
            assignmentId: randomUUID(),
            roleCode: 'organization_administrator',
            scopeKind: 'organization',
            scopeId: organizationId,
          },
        ],
      });
      is(await bind(), 200, 'a manager who teaches picks a policy');

      await asTeacher();
      const proposals = await client.GET(
        '/api/v1/classes/{classId}/study-group-creation-requests',
        inClass,
      );
      is(proposals, 200, 'teacher lists requests');
      await until(startsAt + 1000);
      is(await close(), 200, 'teacher closes the group');
      assert.equal((await client.GET(group, inGroup)).data?.state, 'closed');
      is(await act('invite'), 422, 'a closed group takes nobody');
    } finally {
      await api?.close();
    }
  },
);
